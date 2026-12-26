/** The text log's lines for complaints, their sorting and what a person decided about them (`docs/complaints.md`). */
import type { OfsEvent } from "./events.js";
import { quote } from "./finally-log.js";
import { turnCostText } from "./turn-cost.js";

export function describeComplaintEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "complaint.reported":
      return `complaint: ${quote(e.payload.what)} (cost: ${quote(e.payload.cost, 80)})`;
    case "complaint.dismissed":
      return `complaints ${e.payload.group} dismissed by ${e.payload.by} via ${e.payload.channel}${e.payload.reason === undefined ? "" : `: ${quote(e.payload.reason)}`}`;
    case "complaint.fix_started":
      return `started by ${e.payload.by} via ${e.payload.channel} to fix complaints ${e.payload.group}`;
    case "complaint.taken_out":
      return `complaint ${e.payload.complaint} taken out of ${e.payload.from} into ${e.payload.group} by ${e.payload.by} via ${e.payload.channel}`;
    case "complaint.sort_started":
      return `the factory's complaints are being sorted: ${e.payload.complaints.length} new${e.payload.left === 0 ? "" : `, ${e.payload.left} more wait`}`;
    case "complaint.sorted":
      return `the factory's complaints sorted: ${e.payload.groups.length} groups touched (${turnCostText(e.payload.usage)})`;
    case "complaint.sort_failed":
      return `the factory's complaints not sorted: ${quote(e.payload.reason)}`;
    default:
      return undefined;
  }
}
