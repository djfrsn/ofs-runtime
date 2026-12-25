/**
 * Starts an agent so that what it started does not outlive the process that started it, however
 * that one ended (docs/harness.md, D-agent-children-1). On macOS and Linux each agent has a watch:
 * a small shell beside it, in a process group of its own, that sleeps in a read on a pipe only the
 * starter holds open, as the watch on a command does (`src/exec/commands.ts`).
 *
 * An agent needs more than a command: the harnesses start a shell in a session of its own, which
 * no signal to the agent's group reaches. So when the starter is gone the watch looks at the
 * process table and follows the chain of parents. That chain is lost when the agent ends, which it
 * does when its input ends; the watch therefore holds the starter's end of the agent's input too,
 * and the agent sees no end before the watch has looked. An end the starter gives
 * (`stdin.end()`) shuts the socket down and reaches the agent at once all the same.
 *
 * On Windows the watch is a program of its own (`agent-watch-windows.ts`).
 */
import {
  spawn,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { watchOnWindows } from "./agent-watch-windows.js";

const SH = "/bin/sh";

interface AgentStart {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

/** A started agent, and when the watch on it is over. */
export interface StartedAgent {
  child: ChildProcessWithoutNullStreams;
  /**
   * Resolves when the agent has exited and the watch has ended what it left: of its group on
   * POSIX, all of it on Windows.
   */
  cleared: Promise<void>;
  /** On Windows, whether a watch took hold of the agent; settles once that is known. */
  held?: Promise<boolean>;
}

/**
 * Reads `ps` lines (pid, parent, group, state) and prints the agent's processes as ` pid:group`.
 * `agent` is the agent's process id and group, `last` what the previous look printed, `deep`
 * whether processes outside the group are followed.
 *
 * The agent's are: the members of its group, and of the groups the previous look found; with `deep`
 * every process whose parent is one of them; and every member of a group one of them is in. The
 * last holds because the agent leads a session: a group never spans two sessions, and a session
 * below the agent's was made by a process the agent started. A process that has ended and only
 * waits to be collected is left out.
 */
const FIND = `
$4 !~ /^Z/ { up[$1] = $2; grp[$1] = $3 }
END {
  if (NR == 0) exit 1
  ours[agent] = 1
  n = split(last, seen, " ")
  for (i = 1; i <= n; i++) { split(seen[i], one, ":"); ours[one[2]] = 1 }
  do {
    more = 0
    for (p in up) if (p + 0 > 1 && !(p in found))
      if ((grp[p] in ours) || (deep && (up[p] in found))) {
        found[p] = 1; ours[grp[p]] = 1; more = 1
      }
  } while (more)
  for (p in found) printf " %s:%s", p, grp[p]
}`;

/**
 * What the watch runs; `$1` is the agent's process id. A line on its input says that the agent
 * exited while its starter lives: what is left of its group is ended. Most agents leave nothing,
 * which the shell can tell by itself (a signal 0 to the group finds nobody), so the process table is
 * not read then: that costs more than the rest of an agent's end. The end of the input says
 * that the starter is gone: the agent is stopped, so that it starts nothing more, and everything
 * of it is ended.
 *
 * It looks again every tenth of a second until nothing is left, so a process started between a
 * look and a signal is seen by the next look. Each process is asked to end once; what is left
 * after `asks` looks is killed. Without a usable `ps` it ends the group alone, as the watch of a
 * command does.
 */
const WATCH = `
trap '' INT TERM HUP
if read -r _; then kill -0 -"$1" || exit 0; deep=0 asks=5; else deep=1 asks=20; kill -STOP "$1"; fi
last= looks=0
while [ $looks -lt 50 ]; do
  now=$(ps -A -o pid= -o ppid= -o pgid= -o stat= |
    awk -v agent="$1" -v deep=$deep -v last="$last" '${FIND}') || { looks=; break; }
  [ -n "$now" ] || exit 0
  looks=$((looks + 1))
  for one in $now; do
    if [ $looks -gt $asks ]; then kill -KILL "\${one%:*}"; continue; fi
    case "$last " in *" $one "*) ;; *) kill -TERM "\${one%:*}" ;; esac
  done
  [ $looks -gt 1 ] || [ $deep = 0 ] || kill -CONT "$1"
  last=$now
  sleep 0.1
done
[ -z "$looks" ] || exit 0
looks=0
kill -TERM -"$1"
kill -CONT -"$1"
while [ $looks -lt $asks ] && kill -0 -"$1"; do looks=$((looks + 1)); sleep 0.1; done
kill -KILL -"$1"
`;

/** Starts the watch on a started agent. */
function watchOver(
  child: ChildProcessWithoutNullStreams,
  path: string | undefined,
): Promise<void> {
  const watch: ChildProcess = spawn(
    SH,
    ["-c", WATCH, "sh", String(child.pid)],
    {
      // Not the agent's folder, which may be removed while the watch is there.
      cwd: "/",
      env: { PATH: `${path ?? ""}:/usr/bin:/bin` },
      // A kill of the starter's group does not reach it.
      detached: true,
      // Descriptor 3 is held and never used: the starter's end of the agent's input.
      stdio: ["pipe", "ignore", "ignore", child.stdin],
    },
  );
  watch.stdin?.on("error", () => {
    // The watch is gone; nothing is left to tell it.
  });
  child.once("exit", () => watch.stdin?.end("\n"));
  return new Promise((done) => {
    watch.once("exit", () => done());
    watch.once("error", () => {
      // No agent runs without its watch: the turn fails as with any agent that exited.
      child.kill("SIGKILL");
      done();
    });
  });
}

/** Starts an agent, in a process group of its own on POSIX. */
export function startAgent(start: AgentStart): StartedAgent {
  const posix = process.platform !== "win32";
  const child = spawn(start.command, start.args, {
    cwd: start.cwd,
    env: start.env,
    stdio: ["pipe", "pipe", "pipe"],
    // Own process group, so shutdown reaches the adapter's own children.
    detached: posix,
  });
  if (child.pid === undefined) return { child, cleared: Promise.resolve() };
  if (!posix) return { child, ...watchOnWindows(child, child.pid) };
  try {
    return { child, cleared: watchOver(child, start.env["PATH"]) };
  } catch (error) {
    // The machine has no room for the watch: the caller hears why, and no agent stays without one.
    child.kill("SIGKILL");
    throw error;
  }
}
