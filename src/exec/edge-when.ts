/**
 * `x-ofs.when` on an edge, as the runtime reads it: a condition on a stage's output, or on the
 * answer a person gave at one of its gates (docs/execution.md). `ofs validate` rejects a bad
 * condition with its own diagnostic; this reader still refuses to guess at one that reaches it.
 */
import { z } from "zod";
import type { Edge, Json } from "../model/types.js";
import { ConfigError, xofs } from "./config.js";

/** A JSON scalar: what an edge condition compares (no conversion between the types). */
const Scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
/** `x-ofs.when` as it is written: a mapping, decoded at the boundary and read key by key. */
const WhenEntry = z.record(z.string(), z.json());
type WhenFields = z.infer<typeof WhenEntry>;
const Name = z.string().min(1);

/** What every condition carries beside what it reads. */
interface Compared {
  /** The stage whose outputs, or whose gate, is read; absent means the stage the edge leaves. */
  of?: string;
  equals?: Json;
  in?: Json[];
}

/** A condition on a top-level key of a stage's outputs. */
interface OutputCondition extends Compared {
  output: string;
  gate?: undefined;
  /**
   * The condition holds only when the task's work is also at the commit it was at when the stage
   * was last left with this value (`sameWorkSince`). Never with `of`: it is about the stage left.
   */
  workUnchanged?: true;
}

/** A condition on the choice of the last answer to a gate of a stage. */
interface GateCondition extends Compared {
  gate: string;
  output?: undefined;
  workUnchanged?: undefined;
}

/**
 * `x-ofs.when` on an edge. Exactly one of `output` and `gate`, and exactly one of `equals` and
 * `in`; `workUnchanged` narrows a condition on an output.
 */
export type EdgeCondition = OutputCondition | GateCondition;

/** The value the condition compares against: `equals` a scalar, or a non-empty `in` list. */
function compared(entry: WhenFields, where: string): Compared {
  if (entry["equals"] !== undefined) {
    const equals = Scalar.safeParse(entry["equals"]);
    if (!equals.success)
      throw new ConfigError(`${where}: x-ofs.when.equals must be a scalar`);
    return { equals: equals.data };
  }
  const list = z.array(Scalar).min(1).safeParse(entry["in"]);
  if (!list.success) {
    throw new ConfigError(
      `${where}: x-ofs.when.in must be a non-empty list of scalars`,
    );
  }
  return { in: list.data };
}

/** Whether the condition asks for unchanged work too: `true`, on an output of the stage left. */
function asksUnchanged(entry: WhenFields, where: string): boolean {
  const value = entry["workUnchanged"];
  if (value === undefined) return false;
  const misplaced = entry["gate"] !== undefined || entry["of"] !== undefined;
  if (value !== true || misplaced) {
    throw new ConfigError(
      `${where}: x-ofs.when.workUnchanged is true, beside an output of the stage the edge leaves (no gate and no of)`,
    );
  }
  return true;
}

/** `x-ofs.when` of an edge, or undefined when the edge carries no condition. */
export function edgeCondition(edge: Edge): EdgeCondition | undefined {
  const where = `edge to ${edge.to}`;
  const value = xofs(edge.ext, where)["when"];
  if (value === undefined || value === null) return undefined;
  const entry = WhenEntry.safeParse(value);
  if (!entry.success)
    throw new ConfigError(`${where}: x-ofs.when must be a mapping`);
  const hasEquals = entry.data["equals"] !== undefined;
  const hasIn = entry.data["in"] !== undefined;
  if (hasEquals === hasIn) {
    throw new ConfigError(
      `${where}: x-ofs.when takes exactly one of equals and in`,
    );
  }
  const rest = compared(entry.data, where);
  const of = Name.safeParse(entry.data["of"]);
  if (of.success) rest.of = of.data;
  // What the condition reads: an output key or a gate, never both and never neither.
  const output = Name.safeParse(entry.data["output"]);
  const gate = Name.safeParse(entry.data["gate"]);
  if (output.success && gate.success) {
    throw new ConfigError(
      `${where}: x-ofs.when reads an output key or a gate, never both`,
    );
  }
  const unchanged = asksUnchanged(entry.data, where);
  if (output.success) {
    const condition: OutputCondition = { ...rest, output: output.data };
    if (unchanged) condition.workUnchanged = true;
    return condition;
  }
  if (gate.success) return { ...rest, gate: gate.data };
  throw new ConfigError(
    `${where}: x-ofs.when needs an output key or a gate name`,
  );
}
