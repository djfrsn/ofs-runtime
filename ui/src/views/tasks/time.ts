/**
 * Times the task list and the inbox show that `format.ts` does not have yet, in the current
 * page's words (`src/ui/web/format.ts`): an age that may be unknown, and a local date and time.
 * Candidates for `format.ts`.
 */
import { age } from "../../format.ts";

/** Time since `iso` on the server's clock, or "—" when the log does not say when. */
export function ageOrDash(iso: string | undefined, now: string): string {
  return iso === undefined ? "—" : age(iso, now);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local date and time, to the second: "2026-03-02 09:15:04"; "—" when there is none. */
export function stamp(iso: string | undefined): string {
  if (iso === undefined) return "—";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const date = `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`;
  const time = `${pad2(at.getHours())}:${pad2(at.getMinutes())}:${pad2(at.getSeconds())}`;
  return `${date} ${time}`;
}
