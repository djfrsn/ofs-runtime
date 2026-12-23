/**
 * What the control room's page and its server say to each other about the one act there is on a
 * proposal of the improve loop: dismissing it, as `ofs improve dismiss` does. One schema for both
 * sides; this module imports zod alone (`app/` builds it into the page), as `act.ts` does.
 */
import { z } from "zod";

/** Where the dismissal of a proposal is sent. */
export const DISMISS_PATH = "/api/act/improve/dismiss";

/** The most characters a reason may have. */
export const REASON_LIMIT = 2000;

/** The body of a dismissal: the factory by its id, the proposal, and why (`--reason`). */
export const DismissBody = z.strictObject({
  factory: z.string().trim().min(1).max(200),
  proposal: z.string().regex(/^p-[0-9a-f]{8}-\d{1,4}$/, "not a proposal id"),
  reason: z.string().max(REASON_LIMIT).optional(),
});
export type DismissBody = z.infer<typeof DismissBody>;

/** What the server says of a dismissal it recorded. */
export const Dismissed = z.object({
  proposal: z.object({ id: z.string(), state: z.string() }),
});
export type Dismissed = z.infer<typeof Dismissed>;
