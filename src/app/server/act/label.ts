/**
 * Labels one sample of a scorer for the page: the body of `POST /api/act/label` is one label of
 * the person for one verdict of the judge, written through `labelSample`, which keeps it with who
 * gave it and the channel `control-room`, and writes the agreement record once the walk is over. A person's act alone: a delegate's labels
 * would validate nothing. The answer to the last label of the walk is the first place the judge's
 * verdicts are said.
 */
import type { Acts } from "../../act.js";
import type { LabelBody, Labelled } from "../../act-label.js";
import {
  NoSuchLabelError,
  NoSuchSampleError,
} from "../../../measure/label-write.js";
import { missingFor } from "../../../measure/trust.js";
import { MeasureError } from "../../../measure/scorers.js";
import { RegistryError } from "../../../registry/registry.js";
import { HumanOnlyError } from "../../../runtime/human.js";
import { labelSample } from "../../../runtime/label.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../../runtime/runtime.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** What does the same from a terminal: the labels in a file, compared in one go. */
const agreementCommand = (body: LabelBody) =>
  `${shell(["ofs", "score", "agreement", body.scorer, "--factory", body.factory, "--labels"])} '<a file with your labels>'`;

const firstLine = (text: string) => text.split("\n", 1)[0] ?? "";

function refusalOf(error: unknown, command: string, home: string): ActRefused {
  if (error instanceof ActRefused) return error;
  const said = error instanceof Error ? pathless(error.message, home) : "";
  if (error instanceof HumanOnlyError)
    return new ActRefused(403, said, command);
  // The first line alone: the lines after it list every factory with its folder.
  if (error instanceof RegistryError)
    return new ActRefused(404, firstLine(said), command);
  if (error instanceof NoSuchSampleError)
    return new ActRefused(404, said, command);
  if (error instanceof NoSuchLabelError)
    return new ActRefused(422, said, command);
  if (error instanceof MeasureError) return new ActRefused(404, said, command);
  if (error instanceof FactoryNotRunnableError)
    return new ActRefused(422, said, command);
  return new ActRefused(
    500,
    "the label could not be recorded; the command says why in a terminal",
    command,
  );
}

/** Why a delegate may not label. */
const personOnly = (name: string) =>
  `only a person labels a scorer's samples, and this control room acts as the delegate ${JSON.stringify(name)}: a scorer is validated against a person's own labels`;

/** Records the label of `body` as `acts`, on the machine whose environment is `env`. */
export async function labelFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: LabelBody,
): Promise<Labelled> {
  const command = agreementCommand(body);
  if (acts.kind === "none") throw new ActRefused(403, acts.reason, command);
  if (acts.kind === "delegate")
    throw new ActRefused(403, personOnly(acts.name), command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const { key, taskId, n, left, verdicts, agreement } = await labelSample(
      runtime,
      body,
      { channel: "control-room", interactive: false, name: acts.name },
    );
    const said: Labelled = { key, taskId, labelled: n, left };
    if (verdicts !== undefined)
      said.verdicts = verdicts.map(({ sample, label, agrees }) => ({
        key: sample.key,
        taskId: sample.taskId,
        label,
        judge: sample.judge,
        agrees,
      }));
    if (agreement !== undefined) {
      const { failed, passed, kappa, validated } = agreement;
      said.agreement = {
        n: agreement.n,
        failed,
        passed,
        agreement: agreement.agreement,
        kappa,
        validated,
      };
      const missing = missingFor(agreement, agreement.thresholds);
      if (missing !== undefined) said.agreement.missing = missing;
    }
    return said;
  } catch (error) {
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}
