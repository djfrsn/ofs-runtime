/** The commands that do from a terminal what the page of a task cannot do itself (docs/cli.md). */

/** A word of a command line as a shell reads one argument: in single quotes when it needs them. */
export const shellWord = (word: string) =>
  /^[A-Za-z0-9_./:@=+-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", "'\\''")}'`;

export const retryCommand = (task: string) => `ofs retry ${task}`;
export const cancelCommand = (task: string) => `ofs cancel ${task}`;
export const pauseCommand = (task: string) => `ofs pause ${task}`;
export const resumeCommand = (task: string) => `ofs resume ${task}`;
/** `ofs stop` of one task; a command that is lost by it has to be named. */
export const stopCommand = (task: string, cutsCommand: boolean) =>
  `ofs stop ${task}${cutsCommand ? " --cut-command" : ""}`;
/** `ofs rename`, with the place of the new name. */
export const renameCommand = (task: string) => `ofs rename ${task} '…'`;
export const acceptCommand = (task: string) => `ofs accept ${task}`;

/** The answers to a near match: each names the commit it is about. */
export const confirmCommand = (task: string, commit: string) =>
  `ofs resolve ${task} --confirm ${commit}`;
export const refuseCommand = (task: string, commit: string) =>
  `ofs resolve ${task} --refuse ${commit}`;

/** `ofs resolve`: the note is required, the commit is given only when one is named. */
export function resolveCommand(task: string, note: string, commit: string) {
  const sha = commit.trim();
  const words = ["ofs", "resolve", task];
  if (sha !== "") words.push("--commit", shellWord(sha));
  words.push("--note", note.trim() === "" ? "'…'" : shellWord(note.trim()));
  return words.join(" ");
}
/** `ofs say`: a message to a worker of a task. Words that begin with a dash are not an option. */
export function sayCommand(
  task: string,
  to: string,
  text: string,
  held = false,
) {
  const words = ["ofs", "say", task, "--to", shellWord(to)];
  if (held) words.push("--after-turn");
  if (text.startsWith("-")) words.push("--");
  words.push(text.trim() === "" ? "'…'" : shellWord(text));
  return words.join(" ");
}
/** `ofs reopen`: the words are the reason, given to the worker of the stage it begins at. */
export const reopenCommand = (task: string, from: string, text: string) =>
  [
    "ofs",
    "reopen",
    task,
    "--from",
    shellWord(from),
    // Joined, so that words that begin with a dash are not read as an option.
    text.trim() === "" ? "--note='…'" : shellWord(`--note=${text}`),
  ].join(" ");
/** `ofs qa`: a check of what the task landed that found one bug, with the place of its words. */
export const bugCommand = (
  task: string,
  { severity, category }: { severity: string; category: string },
) =>
  `ofs qa ${task} returned --found='…' --severity=${severity} --category=${category}`;
export const START_COMMAND = "ofs start";

/** `ofs answer`: the command the server gives for the answer, and the note as its text. */
export function answerCommand(command: string, note: string) {
  const text = note.trim();
  return text === "" ? command : `${command} --text ${shellWord(text)}`;
}
