/** The text log's lines for complaints and what a person decided about them (`docs/complaints.md`). */
import type { OfsEvent } from "./events.js";
import { quote } from "./finally-log.js";

export function describeComplaintEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "complaint.reported":
      return `complaint: ${quote(e.payload.what)} (cost: ${quote(e.payload.cost, 80)})`;
    case "complaint.dismissed":
      return `complaints ${e.payload.group} dismissed by ${e.payload.by} via ${e.payload.channel}${e.payload.reason === undefined ? "" : `: ${quote(e.payload.reason)}`}`;
    case "complaint.fix_started":
      return `started by ${e.payload.by} via ${e.payload.channel} to fix complaints ${e.payload.group}`;
    default:
      return undefined;
  }
}
