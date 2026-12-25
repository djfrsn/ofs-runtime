/**
 * A person labels one sample of a scorer: one verdict of its judge, answered by the person before
 * they see any (docs/measure.md, "Labelling one sample at a time"). It acts for the human, as
 * answering a gate does, and refuses inside an agent's session by the same guard: a judge is
 * validated against a person's labels, and an agent's would validate nothing.
 */
import { recordLabel, type Labelled } from "../measure/label-write.js";
import { findScorer } from "../measure/scorers.js";
import { personActor } from "./actor.js";
import { chooseFactory } from "./choose-factory.js";
import { assertHuman, type HumanActor } from "./human.js";
import type { Runtime } from "./runtime.js";

export interface SampleLabel {
  /** The factory: its id, its name or its folder, as `--factory` takes it. */
  factory: string;
  /** The scorer's slug or name. */
  scorer: string;
  /** `<task>/<target>` of a verdict under the scorer's current rubric. */
  key: string;
  label: string;
}

/**
 * Records the label. With the last label of the walk the agreement record is written, and what the
 * judge said of every labelled sample is given back. Before it nothing is given back, and the
 * record is written only of a scorer that is validated, whose trust any label may end.
 */
export async function labelSample(
  runtime: Runtime,
  given: SampleLabel,
  who: HumanActor = {},
): Promise<Labelled> {
  assertHuman(runtime, "label a scorer's sample");
  const entry = await chooseFactory(runtime, given.factory);
  const prepared = await runtime.prepare(entry);
  return recordLabel({
    store: prepared.store,
    scorer: findScorer(prepared.effective, given.scorer),
    key: given.key,
    label: given.label,
    actor: personActor(runtime, who),
    channel: who.channel ?? "cli",
  });
}
