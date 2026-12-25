/** The limits of one automation, for the card on its page: what its file sets, and what is not built. */
import type { Limit } from "../../kit/automation-detail.tsx";
import type { AutomationData } from "./reads.ts";
import { secondsWords } from "./words.ts";

const NOT_BUILT_LIMIT = {
  value: undefined,
  note: "Not built yet",
  notBuilt: true,
};

/** The limits its file sets, in the design's rows, and the design's two that the runtime lacks. */
export function limitsOf(automation: AutomationData): Limit[] {
  const { maxItems, maxOpen, timeoutSeconds, leaseSeconds } = automation;
  const set: Limit[] = [];
  if (maxItems !== undefined)
    set.push({
      label: "Most tasks one poll starts",
      value: String(maxItems),
      note: "maxItems in its file",
    });
  if (maxOpen !== undefined)
    set.push({
      label: "Its tasks open at once",
      value: String(maxOpen),
      note: "maxOpen in its file",
    });
  if (timeoutSeconds !== undefined)
    set.push({
      label: "Time one poll may take",
      value: secondsWords(timeoutSeconds),
      note: "timeoutSeconds in its file",
    });
  if (leaseSeconds !== undefined)
    set.push({
      label: "A claim stands",
      value: secondsWords(leaseSeconds),
      note: "claim.leaseSeconds in its file",
    });
  return [
    ...set,
    { label: "Parallel tasks", bar: { of: 2, full: 0 }, ...NOT_BUILT_LIMIT },
    { label: "Queued", bar: { of: 1, full: 0 }, ...NOT_BUILT_LIMIT },
  ];
}

/** The limits of its file as they are written there, for the chip in the card's head. */
export function limitChip({ maxItems, timeoutSeconds }: AutomationData) {
  const said = [
    maxItems === undefined ? "" : `maxItems ${maxItems}`,
    timeoutSeconds === undefined
      ? ""
      : `timeout ${secondsWords(timeoutSeconds)}`,
  ].filter((word) => word !== "");
  return said.length === 0 ? undefined : said.join(" · ");
}
