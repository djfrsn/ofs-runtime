/** The shape of one row of the registry of diagnostic codes (`codes.ts`). */
import type { Severity } from "../model/types.js";

/** Who enforces a rule: the file reader, the vendored or x-ofs JSON Schema, or runtime code. */
type Enforcer = "parser" | "schema" | "code";

export interface CodeInfo {
  /** Spec section (or `x-ofs` for this runtime's extension). */
  section: string;
  by: Enforcer;
  severity: Severity;
  summary: string;
  /** Checked on the expanded graph (`checkEffective`) rather than on the raw files. */
  postExpansion?: boolean;
}
