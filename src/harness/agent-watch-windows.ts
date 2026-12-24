/**
 * The watch on an agent on Windows (docs/harness.md, D-agent-children-2). Windows has no process
 * groups and gives process ids out again, so the watch is a small program that puts the agent in a
 * job object: the system itself counts every process the agent starts from then on as the job's,
 * whatever becomes of the process in between, and ends the whole job at once.
 *
 * Node cannot make a job, and Windows ships no command that does. So the program is C#, written
 * out below and built once for each person and version by the compiler of the .NET Framework, which
 * is a part of Windows. Where that cannot be, the agent runs without a watch and a line says so.
 */
import {
  execFile,
  spawn,
  type ChildProcess,
  type ChildProcessByStdio,
} from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { describeError } from "./errors.js";

/**
 * The program; its argument is the agent's process id. It ends the agent's processes when its input
 * ends (the runner is gone, however it went) or when the agent has ended. It answers one line:
 * `held` once it watches, `gone` when there is no such agent any more, else why it cannot.
 *
 * What proves that a process is the agent's:
 * - The agent itself: the runner holds the agent's process open when it starts this program, and an
 *   id is not given out again while somebody holds its process. So the process with that id is the
 *   agent unless it was created after this program was.
 * - What the agent starts from then on: it is in the job, by the system's own account.
 * - What the agent started before (`Sweep`): its parent id is that of a process held open here, and
 *   it was created after that process. The id has named that one process since it was created.
 *
 * Written for the compiler Windows ships, which knows C# 5 and nothing later.
 */
export const WATCH_SOURCE = String.raw`
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading;

public sealed class AgentWatch {
  sealed class Held {
    public IntPtr Process;
    public IntPtr Job;
    public long Created;
  }

  // Terminate, set quota (to put it in a job), query limited information, synchronize.
  const uint Access = 0x0001 | 0x0100 | 0x1000 | 0x100000;
  const int NoSuchProcess = 87;
  static readonly IntPtr Self = new IntPtr(-1);
  static readonly IntPtr Invalid = new IntPtr(-1);

  readonly Dictionary<uint, Held> held = new Dictionary<uint, Held>();

  /** Holds a process open, so that its id names nothing else, and puts it in a job of its own. */
  public void Hold(uint id, IntPtr process) {
    var one = new Held { Process = process, Created = Created(process), Job = KillingJob() };
    if (!AssignProcessToJobObject(one.Job, process)) {
      int error = Marshal.GetLastWin32Error();
      CloseHandle(one.Job);
      one.Job = IntPtr.Zero;
      // One that has ended needs no job; what it started is still found by its id.
      if (WaitForSingleObject(process, 0) != 0 && held.Count == 0) throw new Win32Exception(error);
    }
    held[id] = one;
  }

  /**
   * Holds what the held processes started before they were in a job. A process that is held is in
   * its job before the next look, so what it starts later needs no look: the last one finds nothing.
   */
  public void Sweep() {
    for (bool more = true; more;) {
      more = false;
      foreach (ProcessEntry one in Processes()) {
        if (held.ContainsKey(one.Id) || !held.ContainsKey(one.Parent)) continue;
        IntPtr process = OpenProcess(Access, false, one.Id);
        if (process == IntPtr.Zero) continue;
        if (InOurJob(process) || !StartedByHeld(process)) {
          CloseHandle(process);
          continue;
        }
        Hold(one.Id, process);
        more = true;
      }
    }
  }

  /** Ends every process held and all of their jobs, and waits until the jobs are empty. */
  public void End() {
    for (int looks = 0; looks < 500; looks++) {
      bool left = false;
      foreach (Held one in held.Values) {
        TerminateProcess(one.Process, 1);
        if (one.Job == IntPtr.Zero) continue;
        TerminateJobObject(one.Job, 1);
        Accounting count;
        if (QueryInformationJobObject(one.Job, 1, out count, Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero)
          && count.ActiveProcesses > 0) left = true;
      }
      if (!left) return;
      Thread.Sleep(10);
    }
  }

  /** Read from the open process and not from the list, whose ids may be another's by now. */
  bool StartedByHeld(IntPtr process) {
    var info = new IntPtr[6];
    int length;
    if (NtQueryInformationProcess(process, 0, info, IntPtr.Size * info.Length, out length) != 0) return false;
    Held parent;
    return held.TryGetValue(unchecked((uint)info[5].ToInt64()), out parent) && Created(process) > parent.Created;
  }

  bool InOurJob(IntPtr process) {
    foreach (Held one in held.Values) {
      bool inside;
      if (one.Job != IntPtr.Zero && IsProcessInJob(process, one.Job, out inside) && inside) return true;
    }
    return false;
  }

  /** A job that ends its processes when its last handle closes, so also when this program is killed. */
  static IntPtr KillingJob() {
    IntPtr job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
    if (job == IntPtr.Zero) throw new Win32Exception();
    var limits = new Limits { LimitFlags = 0x2000 };
    if (!SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(typeof(Limits)))) throw new Win32Exception();
    return job;
  }

  static long Created(IntPtr process) {
    long created, exited, kernel, user;
    if (!GetProcessTimes(process, out created, out exited, out kernel, out user)) throw new Win32Exception();
    return created;
  }

  static List<ProcessEntry> Processes() {
    var found = new List<ProcessEntry>();
    IntPtr list = CreateToolhelp32Snapshot(2, 0);
    if (list == Invalid) return found;
    var one = new ProcessEntry { Size = (uint)Marshal.SizeOf(typeof(ProcessEntry)) };
    for (bool more = Process32FirstW(list, ref one); more; more = Process32NextW(list, ref one)) found.Add(one);
    CloseHandle(list);
    return found;
  }

  /** Opens a process; zero when there is none with this id. */
  public static IntPtr Open(uint id) {
    IntPtr process = OpenProcess(Access, false, id);
    int error = Marshal.GetLastWin32Error();
    if (process == IntPtr.Zero && error != NoSuchProcess) throw new Win32Exception(error);
    return process;
  }

  static void Say(string line) {
    try {
      Console.Out.WriteLine(line);
      Console.Out.Flush();
    } catch (Exception) {
      // The runner is gone; its end is seen on the input.
    }
  }

  static int Main(string[] args) {
    var watch = new AgentWatch();
    IntPtr agent;
    try {
      uint id = UInt32.Parse(args[0]);
      agent = Open(id);
      if (agent == IntPtr.Zero || Created(agent) > Created(Self)) {
        Say("gone");
        return 0;
      }
      watch.Hold(id, agent);
    } catch (Exception error) {
      Say(error.Message);
      return 1;
    }
    // From here on the agent's life hangs on this program's: nothing may throw.
    try {
      watch.Sweep();
    } catch (Exception) {
      // What was found is held, and what the agent starts from now on is in its job.
    }
    var gone = new ManualResetEvent(false);
    var reader = new Thread(() => {
      try {
        using (var input = Console.OpenStandardInput()) while (input.ReadByte() != -1) { }
      } catch (Exception) {
        // A broken pipe is an end too.
      }
      gone.Set();
    });
    reader.IsBackground = true;
    reader.Start();
    Say("held");
    WaitForMultipleObjects(2, new IntPtr[] { agent, gone.SafeWaitHandle.DangerousGetHandle() }, false, 0xFFFFFFFF);
    watch.End();
    return 0;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct Limits {
    public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
    public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
    public uint ActiveProcessLimit;
    public UIntPtr Affinity;
    public uint PriorityClass, SchedulingClass;
    public ulong Reads, Writes, Others, ReadBytes, WriteBytes, OtherBytes;
    public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct Accounting {
    public long UserTime, KernelTime, PeriodUserTime, PeriodKernelTime;
    public uint PageFaults, TotalProcesses, ActiveProcesses, TerminatedProcesses;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct ProcessEntry {
    public uint Size, Usage, Id;
    public UIntPtr Heap;
    public uint Module, Threads, Parent;
    public int Priority;
    public uint Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string File;
  }

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool GetProcessTimes(IntPtr process, out long created, out long exited, out long kernel, out long user);
  [DllImport("kernel32.dll")]
  static extern bool TerminateProcess(IntPtr process, uint code);
  [DllImport("kernel32.dll")]
  static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll")]
  static extern uint WaitForMultipleObjects(uint count, IntPtr[] handles, bool all, uint ms);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
  [DllImport("kernel32.dll")]
  static extern bool QueryInformationJobObject(IntPtr job, int kind, out Accounting count, int size, IntPtr length);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")]
  static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
  [DllImport("kernel32.dll")]
  static extern bool TerminateJobObject(IntPtr job, uint code);
  [DllImport("kernel32.dll")]
  static extern IntPtr CreateToolhelp32Snapshot(uint kind, uint id);
  [DllImport("kernel32.dll")]
  static extern bool Process32FirstW(IntPtr list, ref ProcessEntry one);
  [DllImport("kernel32.dll")]
  static extern bool Process32NextW(IntPtr list, ref ProcessEntry one);
  [DllImport("ntdll.dll")]
  static extern int NtQueryInformationProcess(IntPtr process, int kind, [Out] IntPtr[] info, int size, out int length);
}
`;

/** The machine a watch is started on. */
interface Machine {
  env: NodeJS.ProcessEnv;
  /** Takes the line that says that nothing watches an agent. */
  say: (line: string) => void;
}

interface WindowsWatch {
  /** Whether the watch took hold of the agent; settles once that is known. */
  held: Promise<boolean>;
  /** Resolves when the agent has exited and the watch has ended what it left. */
  cleared: Promise<void>;
}

/**
 * Where the built program is kept: the folder Windows gives a person for what a program can make
 * again. Not the runtime's home: Windows removes no file of a program that runs, so a watch
 * would hold the home. The name says which source it was built from.
 */
export function watchProgram(env: NodeJS.ProcessEnv): string {
  const local = env["LOCALAPPDATA"];
  if (!local)
    throw new Error("LOCALAPPDATA names no folder to build the watch in");
  const version = createHash("sha256").update(WATCH_SOURCE).digest("hex");
  return join(local, "ofs-runtime", `agent-watch-${version.slice(0, 12)}.exe`);
}

/** Builds `sources` with the compiler of the .NET Framework, as `program.exe` in `folder`. */
export async function compile(
  folder: string,
  sources: ReadonlyMap<string, string>,
  env: NodeJS.ProcessEnv,
  options: readonly string[] = [],
): Promise<string> {
  const framework = join(
    env["SystemRoot"] ?? String.raw`C:\Windows`,
    "Microsoft.NET",
  );
  const compiler = ["Framework64", "Framework"]
    .map((bits) => join(framework, bits, "v4.0.30319", "csc.exe"))
    .find((file) => existsSync(file));
  if (compiler === undefined)
    throw new Error(`there is no .NET Framework 4 compiler in ${framework}`);
  await Promise.all(
    [...sources].map(([name, text]) => writeFile(join(folder, name), text)),
  );
  const args = ["/nologo", "/target:winexe", "/out:program.exe", ...options];
  await new Promise<void>((done, fail) => {
    execFile(
      compiler,
      [...args, ...sources.keys()],
      // The system's own variables are there all the same: Node adds them on Windows.
      { cwd: folder, env: {}, windowsHide: true },
      (error, stdout) => {
        if (error)
          fail(new Error(stdout.trim().slice(0, 1000) || error.message));
        else done();
      },
    );
  });
  return join(folder, "program.exe");
}

/** Builds the watch beside its place and renames it there, so one that is there is whole. */
async function build(program: string, env: NodeJS.ProcessEnv): Promise<void> {
  await mkdir(dirname(program), { recursive: true });
  const folder = await mkdtemp(`${program}.`);
  try {
    const made = await compile(
      folder,
      new Map([["watch.cs", WATCH_SOURCE]]),
      env,
    );
    await rename(made, program);
  } catch (error) {
    // Another process may have put the same program there first.
    if (!existsSync(program)) throw error;
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * The builds of this process: agents that start together wait for one. One that failed is not tried
 * again; one that succeeded is forgotten, so a program that is gone later is built again.
 */
const builds = new Map<string, Promise<void>>();

async function built(program: string, env: NodeJS.ProcessEnv): Promise<void> {
  const building = builds.get(program) ?? build(program, env);
  builds.set(program, building);
  await building;
  builds.delete(program);
}

type WatchProcess = ChildProcessByStdio<Writable, Readable, null>;

/** Starts the program on an agent whose process this one still holds. */
function startWatch(program: string, agent: number): WatchProcess {
  const watch = spawn(program, [String(agent)], {
    // Not the agent's folder, which Windows would not remove while the watch is there.
    cwd: dirname(program),
    env: {},
    // Node's other children end with it on Windows: it keeps them in a job of its own.
    detached: true,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  watch.stdin.on("error", () => {
    // The watch is gone; nothing is left to tell it.
  });
  return watch;
}

/** The one line the watch says. */
function answerOf(watch: WatchProcess): Promise<string> {
  return new Promise((done, fail) => {
    let text = "";
    watch.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      text += chunk;
      if (text.includes("\n")) done(text.trim());
    });
    watch.once("error", fail);
    watch.once("close", () => done(text.trim() || "it ended without a word"));
  });
}

const over = (watch: ChildProcess): Promise<void> =>
  new Promise((done) => {
    watch.once("exit", () => done());
    watch.once("error", () => done());
  });

/** The lines this process has said: once for a reason is enough, however many agents it starts. */
const said = new Set<string>();

const THIS_MACHINE: Machine = {
  env: process.env,
  say: (line) => {
    if (said.has(line)) return;
    said.add(line);
    process.stderr.write(`${line}\n`);
  },
};

/**
 * Puts a watch on an agent that was started in this same turn of the event loop. The agent does not
 * wait for it: where the program has to be built first, the watch comes when it is.
 */
export function watchOnWindows(
  child: ChildProcess,
  pid: number,
  { env, say }: Machine = THIS_MACHINE,
): WindowsWatch {
  // While Node has not told of the exit it holds the process, and the id is the agent's.
  const running = () => child.exitCode === null && child.signalCode === null;
  let ended: Promise<void> | undefined;
  const watch = async (): Promise<boolean> => {
    const program = watchProgram(env);
    if (!existsSync(program)) await built(program, env);
    if (!running()) return false;
    const started = startWatch(program, pid);
    ended = over(started);
    const answer = await answerOf(started);
    if (answer !== "held" && answer !== "gone") throw new Error(answer);
    return answer === "held";
  };
  const exited = new Promise<void>((done) => {
    child.once("exit", () => done());
  });
  return {
    held: watch().catch((error: unknown) => {
      if (running())
        say(
          `ofs: nothing watches the agents of this process: if it is killed, what they started goes on running (docs/harness.md): ${describeError(error)}`,
        );
      return false;
    }),
    cleared: exited.then(() => ended),
  };
}

/**
 * Whether an agent would be watched on this machine, for `ofs doctor`: builds the program when it is
 * not there and starts it on a process of its own, which ends before this returns. Gives the
 * reason why nothing would watch, or undefined when the watch took hold.
 */
export async function tryWatch(
  env: NodeJS.ProcessEnv,
): Promise<string | undefined> {
  try {
    const program = watchProgram(env);
    // Not through `built`: a server that asks again is to see that the reason is gone.
    if (!existsSync(program)) await build(program, env);
    const child = spawn(process.execPath, ["-e", "process.stdin.resume()"], {
      windowsHide: true,
      stdio: ["pipe", "ignore", "ignore"],
    });
    const ends = [over(child)];
    child.stdin.on("error", () => {
      // It has ended already.
    });
    try {
      if (child.pid === undefined) return "the check could not start a process";
      const watch = startWatch(program, child.pid);
      ends.push(over(watch));
      const answer = await answerOf(watch);
      if (answer === "gone")
        return "the process of the check ended before it was watched";
      return answer === "held" ? undefined : answer;
    } finally {
      child.stdin.end();
      await Promise.all(ends);
    }
  } catch (error) {
    return describeError(error);
  }
}
