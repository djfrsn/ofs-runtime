/** The times a task waits for, as a clock shows them; `docs/ui/tasks.md`. */
import { timeText } from "../kit/format.ts";

/** `14:30`, and with its day when that is another one. */
export function clock(at: string, now: string): string {
  const time = timeText(at);
  const [day, hour = ""] = time.split(" ");
  const short = hour.slice(0, 5);
  return day === timeText(now).split(" ")[0]
    ? short
    : `${(day ?? "").slice(5)} ${short}`;
}

/** The same of a time that is still to come; nothing of one that has passed. */
export const clockAhead = (at: string | undefined, now: string) =>
  at !== undefined && Date.parse(at) > Date.parse(now)
    ? clock(at, now)
    : undefined;

/** `Tries again 14:30`; nothing once that time has passed. */
export function againAt(word: string, at: string | undefined, now: string) {
  const time = clockAhead(at, now);
  return time === undefined ? undefined : `${word} ${time}`;
}
