/** The names of the drafts of New task: one of each field for each factory. */
import { clearDraft } from "../../kit/draft.ts";

const FIELDS = [
  "request",
  "ticket",
  "name",
  "criteria",
  "branch",
  "landsIn",
] as const;

export const draftOf = (factory: string, field: (typeof FIELDS)[number]) =>
  `new-task:${factory}:${field}`;

/** The task was started: its form keeps nothing any more. */
export function clearDrafts(factory: string): void {
  for (const field of FIELDS) clearDraft(draftOf(factory, field));
}
