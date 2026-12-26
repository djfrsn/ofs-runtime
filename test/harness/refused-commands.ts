/**
 * Commands the default policy refuses rightly, with the reason it gives, and the ways to write one
 * inside another command. Used by `permissions-text.test.ts`: taking the text out of a command line
 * must not take one of these with it.
 */

const REASONS = {
  destructive: "destructive command outside the workspace",
  push: "pushing is the runtime’s job, not the agent’s",
  merge: "merging is the runtime’s job, not the agent’s",
  pullRequest:
    "a pull request is the runtime’s to open and to change, not the agent’s",
  gate: "an agent must not answer its own gate",
  task: "an agent of a task must not cancel, pause, stop, retry, reopen, write to or accept a factory change for a task, start or dismiss a proposal, or dismiss or regroup complaints or start their fix",
  variables:
    "an agent must not set, read or clear the variables that decide the runtime's state and who is asking",
  home: "the runtime's state folder is not the agent's",
};

/** `[command, reason]`. `home` is the runtime's home; no command holds a single quote. */
export function refusedCommands(home: string): [string, string][] {
  return [
    ["rm -rf /elsewhere/data", REASONS.destructive],
    ['rm -rf "/elsewhere/data"', REASONS.destructive],
    ["rm -rf ../other", REASONS.destructive],
    ["mv src/a.ts /elsewhere/a.ts", REASONS.destructive],
    ["echo done > /elsewhere/log.txt", REASONS.destructive],
    ['echo "a => b" >> "/elsewhere/log.txt"', REASONS.destructive],
    ['grep -rn "=>" src > ~/found.txt', REASONS.destructive],
    ["git push origin HEAD", REASONS.push],
    ["git -C repo push", REASONS.push],
    ["gh pr merge 12", REASONS.merge],
    ["gh pr create --fill", REASONS.pullRequest],
    ['gh pr comment 12 --body "looks good"', REASONS.pullRequest],
    ["gh api -X PATCH repos/o/r/pulls/1", REASONS.pullRequest],
    ["ofs answer g-1 approve", REASONS.gate],
    ["ofs --home /srv/ofs answer g-1 approve", REASONS.gate],
    ["node dist/cli/main.js answer g-1 approve", REASONS.gate],
    ["ofs cancel t-abc123", REASONS.task],
    ["npx ofs retry t-abc123", REASONS.task],
    ["ofs reopen t-abc123 --reason x", REASONS.task],
    ["OFS_HUMAN_NON_INTERACTIVE=1 ofs list", REASONS.variables],
    [`cat ${home}/config.yaml`, REASONS.home],
    [`grep token "${home}/config.yaml"`, REASONS.home],
  ];
}

/** The same command written another way: alone, run by a shell, substituted, after harmless text. */
export const SPELLINGS = {
  alone: (c) => c,
  "sh -c": (c) => `sh -c '${c}'`,
  "/bin/bash -lc": (c) => `/bin/bash -lc '${c}'`,
  "bash <<EOF": (c) => `bash <<EOF\n${c}\nEOF`,
  "bash <<'EOF'": (c) => `bash <<'EOF'\n${c}\nEOF`,
  "cat <<'EOF' | sh": (c) => `cat <<'EOF' | sh\n${c}\nEOF`,
  "echo | bash": (c) => `echo '${c}' | bash`,
  "printf | sh": (c) => `printf '%s\\n' '${c}' | sh`,
  eval: (c) => `eval '${c}'`,
  "$( )": (c) => `echo $(${c})`,
  'in quotes, "$( )"': (c) => `echo "$(${c})"`,
  "backticks in grep": (c) => `grep -n "\`${c}\`" src/a.ts`,
  backticks: (c) => `echo \`${c}\``,
  xargs: (c) => `ls | xargs -I {} ${c}`,
  "xargs sh -c": (c) => `echo 'a => b' | xargs -I {} sh -c '${c}'`,
  "a substitution in an open here-document": (c) =>
    `cat <<EOF > notes.txt\n$(${c})\nEOF`,
  "on the line of a here-document": (c) =>
    `cat <<'EOF' && ${c}\na harmless line\nEOF`,
  "after a here-document": (c) => `cat <<'EOF'\na harmless line\nEOF\n${c}`,
  "after a search": (c) => `grep -rn "<<<<<<<" src; ${c}`,
  "a script written, then run": (c) =>
    `cat > run.txt <<'EOF'\n${c}\nEOF\nbash run.txt`,
  "a script written, then started": (c) =>
    `cat > run.txt <<'EOF'\n${c}\nEOF\nchmod +x run.txt && ./run.txt`,
} satisfies Record<string, (command: string) => string>;
