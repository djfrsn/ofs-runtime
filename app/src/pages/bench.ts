/** What a page gives the made-up server (`shell/seed.ts`): its states, by the id in the address. */
import type { OverviewResponse } from "../../../src/ui/server/api-types.ts";

/** One state of a page: what the server answers in it. */
export interface PageState {
  readonly name: string;
  /** The answer to `/api/overview`, which the frame reads too; the frame's own without it. */
  readonly overview?: OverviewResponse;
  /** The answers to what else the page asks for, by path and search. */
  readonly answers?: ReadonlyMap<string, object>;
  /** Whether the server answers at all; it does without this. */
  readonly server?: "not yet" | "no";
}

export type PageBench = ReadonlyMap<string, PageState>;
