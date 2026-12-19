/** Joins class names, leaving out the ones that are switched off. */
export function cx(...names: ReadonlyArray<string | false | null>): string {
  return names.filter((name) => name !== false && name !== null).join(" ");
}
