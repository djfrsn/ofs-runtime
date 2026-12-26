/** What a test file protects. */
export type Group = "data" | "protection" | "ordinary";

/** The groups, the one that weighs most first, each with what a failure in it means. */
export const GROUPS: Readonly<Record<Group, string>>;

/** The group the text of a test file names; undefined when it names none. */
export function groupNamed(text: string): Group | undefined;

/** The group of a test file, by its path from the root of the checkout; throws when it is not there. */
export function groupOf(file: string, root?: string): Group;
