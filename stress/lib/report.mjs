/** The last line of a scenario that broke. */

/** `check.mjs` quotes at most this many characters of it (guarantees/run-command.mjs). */
const QUOTED = 300;

/**
 * The first problem, how many more there are, and the seed and sizes to run it with again. The
 * settings are never what is cut off: without the seed the line is of no use.
 */
export function lastWords(problems, settings) {
  const pairs = Object.entries(settings).map(
    ([name, value]) => `${name}=${value}`,
  );
  const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : "";
  const end = `${more} [${pairs.join(" ")}]`;
  const room = QUOTED - end.length;
  const first = problems[0].replace(/\s+/g, " ");
  const cut = first.length > room ? `${first.slice(0, room - 3)}...` : first;
  return `${cut}${end}`;
}
