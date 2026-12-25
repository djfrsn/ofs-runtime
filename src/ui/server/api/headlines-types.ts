/** The answer of `GET /api/headlines` (`headlines.ts`), as the Dashboard reads it. */
import type { Headlines } from "../../../numbers/index.js";
import type { NumbersResponse } from "../api-types.js";

export interface HeadlinesResponse {
  /** The server's clock when it answered. */
  now: string;
  range: NumbersResponse["range"];
  /** Over every factory that can be read; null when none can. */
  total: Headlines | null;
  /** Each registered factory that can be read, one that never ran included. */
  factories: (Headlines & { id: string })[];
  /** How many registered factories cannot be read: `total` is without them. */
  notRead: number;
  /** What each number means, by its id, in the words the Metrics page has. */
  definitions: Record<string, string>;
}
