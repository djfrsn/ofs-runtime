/** What a page gives the made-up server (`shell/seed.ts`): its states, by the id in the address. */
import type { Allowed } from "../shell/notices.ts";
import type { OverviewResponse } from "../../../src/ui/server/api-types.ts";

/** One state of a page: what the server answers in it. */
/** An answer of the made-up server that is text and not JSON: a document, the output of a check. */
export class PlainText {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

export interface PageState {
  readonly name: string;
  /** Where it is opened, after the factory in the address (`tasks/t-1`); at the page without it. */
  readonly at?: string;
  /** The answer to `/api/overview`, which the frame reads too; the frame's own without it. */
  readonly overview?: OverviewResponse;
  /** The answers to what else the page asks for, by path and search. */
  readonly answers?: ReadonlyMap<string, object>;
  /** The paths of what the server has not answered yet, while it has answered the rest. */
  readonly awaited?: readonly string[];
  /** Whether the server answers at all; it does without this. */
  readonly server?: "not yet" | "no";
  /** What the server does with an act that is sent to it; it has no acting routes without this. */
  readonly act?: MadeUpAct;
  /** What this browser kept from an earlier visit: a draft, by its key in the storage. */
  readonly kept?: ReadonlyMap<string, string>;
  /** The experimental features are switched on; they always are at a page of one of them. */
  readonly experimental?: true;
  /** What the browser says of notices before the reader is asked, and what the reader answers. */
  readonly notices?: { readonly before: Allowed; readonly answer?: Allowed };
}

/** How the made-up server answers an act. */
export interface MadeUpAct {
  /** `never` for a server that has not answered yet. */
  readonly status: number | "never";
  /** The body of its answer. */
  readonly says?: object;
  /**
   * After an act it took: the answers it gives from then on, in place of those of the same path,
   * and the task its stream tells an event of.
   */
  readonly after?: {
    readonly task: string;
    readonly answers: ReadonlyMap<string, object>;
  };
}

export type PageBench = ReadonlyMap<string, PageState>;
