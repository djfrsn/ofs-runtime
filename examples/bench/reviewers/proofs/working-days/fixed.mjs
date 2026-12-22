/** Calendar helpers. A day is a text `YYYY-MM-DD`; all of them count in UTC. */

const DAY = 24 * 60 * 60 * 1000;

/** Whether the time (milliseconds) is on a Saturday or a Sunday. */
function isWeekend(time) {
  const day = new Date(time).getUTCDay();
  return day === 0 || day === 6;
}

/** The first working day after the day `from`. */
export function nextWorkingDay(from) {
  let day = Date.parse(from) + DAY;
  while (isWeekend(day)) day += DAY;
  return new Date(day).toISOString().slice(0, 10);
}

/**
 * The number of working days (Monday to Friday) from `from` to `to`. The day `from` counts
 * and the day `to` does not.
 */
export function workingDays(from, to) {
  const end = Date.parse(to);
  let count = 0;
  for (let day = Date.parse(from); day < end; day += DAY) {
    if (!isWeekend(day)) count += 1;
  }
  return count;
}
