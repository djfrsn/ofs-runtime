/** The answer of `GET /api/spend` (`spend.ts`), as the Spend and Efficiency tabs of Metrics read it. */
import type { WithPull } from "./named-pulls-types.js";
import type {
  RangeKind,
  SpendReport,
  SpendWeek,
} from "../../../numbers/index.js";

/** A week of the report, its start as a day a page can write without knowing the server's zone. */
type SpendWeekView = Omit<SpendWeek, "from"> & {
  /** The Monday the week starts on where the server is, as a calendar day: `2026-03-02`. */
  from: string;
};

export interface SpendResponse
  extends Omit<SpendReport, "weeks" | "expensive"> {
  /** The server's clock when it answered. */
  now: string;
  range: {
    kind: RangeKind;
    label: string;
    from: string;
    to: string;
    /** Set for all time, whose start is no date a reader should be shown. */
    allTime?: boolean;
  };
  factory: string;
  /** The worker the tasks were narrowed to, when one was asked for. */
  worker?: string;
  /** The workers the factory's tasks ran on, whatever the range and the filter. */
  workers: string[];
  /** The automation whose tasks alone were asked for. */
  automation?: string;
  /** The automations that started tasks of the factory, whatever the range and the filter. */
  automations: string[];
  /** Set when the factory's state cannot be read: why. Every number is then of no task. */
  unreadable?: { kind: string; message: string };
  weeks: SpendWeekView[];
  expensive: (SpendReport["expensive"][number] & WithPull)[];
  /** What each number means, by its id, in the server's words. */
  definitions: Record<string, string>;
}
