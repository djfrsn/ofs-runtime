/** The forge the watch asks, and the repository there. */
export const HOST: string;
export const REPOSITORY: string;

/** The GraphQL query that reads one commit and the checks that reported on it. */
export const COMMIT: string;

/** The GraphQL query that reads a commit and those before it, each with its checks. */
export const LINE: string;

/** Where the forge lists the rules in force for a branch. */
export function rulesPath(branch: string): string;
