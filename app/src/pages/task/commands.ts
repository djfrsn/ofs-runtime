/** The commands that do from a terminal what the page of a task cannot do itself (docs/cli.md). */

/** A word of a command line as a shell reads one argument: in single quotes when it needs them. */
export const shellWord = (word: string) =>
  /^[A-Za-z0-9_./:@=+-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", "'\\''")}'`;

export const retryCommand = (task: string) => `ofs retry ${task}`;
export const cancelCommand = (task: string) => `ofs cancel ${task}`;
export const acceptCommand = (task: string) => `ofs accept ${task}`;

/** `ofs resolve`: the note is required, the commit is given only when one is named. */
export function resolveCommand(task: string, note: string, commit: string) {
  const sha = commit.trim();
  const words = ["ofs", "resolve", task];
  if (sha !== "") words.push("--commit", shellWord(sha));
  words.push("--note", note.trim() === "" ? "'…'" : shellWord(note.trim()));
  return words.join(" ");
}
