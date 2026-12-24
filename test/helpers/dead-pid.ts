/**
 * A process id that names nobody. Linux gives out ids up to 4194304 and macOS up to 99998, and
 * Windows gives out the low ones first. The id of a process that has just ended is no such id:
 * Windows gives it to the next process at once.
 */
export const DEAD_PID = 2 ** 30 - 1;
