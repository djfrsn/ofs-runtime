/** The longest reason written to the outputs, in characters. */
export const REASON_LIMIT: number;

/** The GraphQL query that reads the pull request and its place in the queue. */
export const READ: string;

/** The GraphQL mutation that adds the pull request to the queue. */
export const ADD: string;

/** The GraphQL mutation that merges the pull request (LAND_BY=merge). */
export const MERGE: string;

/** The GraphQL query that reads the checks of the commit a removal names. */
export const CHECKS: string;
