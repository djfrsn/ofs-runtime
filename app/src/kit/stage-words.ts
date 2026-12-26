/**
 * How a stage is named to a person. A blueprint gives it an identifier alone (`early_result`); the
 * name is made from that here and nowhere else ("Early result"). Where the identifier is a value a
 * person types or copies (a command, an address, a filter) it stays as it is.
 */
export function stageName(id: string): string {
  const words = id.replaceAll(/[_-]+/g, " ").trim();
  return words === "" ? id : words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * How a worker is named to a person, by the same rule: `lifecycle-worker` reads "Lifecycle worker".
 * A shared worker staffed as it is has a reference for its id (`@ofs/core/triage`), which keeps the
 * spelling of the file.
 */
export const workerName = (id: string, again?: number): string =>
  (id.includes("/") ? id : stageName(id)) +
  (again === undefined ? "" : ` ${again}`);
