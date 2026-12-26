/**
 * The kinds of a complaint (docs/complaints.md, "Kinds"). The list is the data file beside this one:
 * its order is the order an agent is shown.
 */
import kinds from "./complaint-kinds.json" with { type: "json" };

export interface ComplaintKind {
  id: string;
  /** What a person reads. */
  label: string;
  /** What belongs to it, in one line. */
  holds: string;
}

export const COMPLAINT_KINDS: readonly ComplaintKind[] = kinds;

/** The kind of a complaint whose agent named none, or none of the list. */
const OTHER: ComplaintKind = {
  id: "other",
  label: "Something else",
  holds: "whatever none of the others holds",
};

/** The kind an agent named, by its id; undefined for "something else" and for what the list does not have. */
export function givenKind(id: string | undefined): string | undefined {
  const named = id?.trim().toLowerCase();
  return named === OTHER.id
    ? undefined
    : COMPLAINT_KINDS.find((kind) => kind.id === named)?.id;
}

/** The kind as a person reads it. */
export const kindNamed = (id: string | undefined): ComplaintKind =>
  COMPLAINT_KINDS.find((kind) => kind.id === (id ?? OTHER.id)) ?? OTHER;
