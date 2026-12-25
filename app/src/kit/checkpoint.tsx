/**
 * Checkpoints on the page of a task: the choice, under a gate's answers, of how far the answer
 * sends the task (`RunUntil`, which is `ofs answer --to`), and the card of a task that stopped
 * where it was sent (`CheckpointCard`), whose ways on the page gives it.
 */
import type { ReactNode } from "react";
import "./checkpoint.css";
import { Command } from "./command.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";
import { stageName } from "./stage-words.ts";

type StepHue = "triage" | "spec" | "implement" | "security" | "neutral";

/** What the chosen target makes of a step of the way. */
export type StepDoes =
  | "runs"
  | "preapproved"
  | "passes"
  | "stops-here"
  | "stops-for-you"
  | "later";

export interface PlanStep {
  readonly name: string;
  readonly kind: "stage" | "gate" | "checkpoint";
  readonly hue?: StepHue | undefined;
  /** What it is, in a word after its name: "stage", "gate". */
  readonly words: string;
  readonly does: StepDoes;
  /** Under it: why it does that. */
  readonly sub?: string | undefined;
  /** The gate stops whatever is chosen: its badge wears a lock. */
  readonly locked?: boolean | undefined;
}

export interface RunTarget {
  readonly id: string;
  readonly label: string;
  /** The way there in short: "spec · stops at spec-review". */
  readonly sub: string;
  /** The way by its identifiers, as the title of `sub`. */
  readonly subKnown?: string | undefined;
  readonly recommended?: boolean | undefined;
  /** Why the chosen answer cannot send its task there: the target is off, and a press says this. */
  readonly off?: string | undefined;
}

/** Why nobody at this page may choose, and the command that says it from a person's terminal. */
export interface RunLocked {
  readonly why: string;
  readonly command?: string | undefined;
}

const BADGES = {
  runs: { icon: "check", text: "Runs" },
  preapproved: { icon: "link", text: "Pre-approved by this answer" },
  passes: { icon: "flag", text: "Passes" },
  "stops-here": { icon: "flag", text: "Stops here" },
  "stops-for-you": { icon: "hand", text: "Stops for you" },
  later: { icon: undefined, text: "After you continue" },
} satisfies Record<
  StepDoes,
  { readonly icon: RecordIconName | undefined; readonly text: string }
>;

/** The mark of a step: a square in its stage's hue, a gate's hand, a checkpoint's flag. */
const StepMark = (props: {
  readonly kind: PlanStep["kind"];
  readonly hue?: StepHue | undefined;
  /** A gate that stops whatever is chosen: a lock in place of the hand. */
  readonly locked?: boolean | undefined;
}) => (
  <span
    className="ofs-run-step-mark"
    data-kind={props.kind}
    data-hue={props.hue ?? "neutral"}
    data-locked={props.locked}
    aria-hidden="true"
  >
    {props.kind === "stage" ? (
      <span className="ofs-run-step-dot" />
    ) : (
      <RecordIcon
        name={props.kind !== "gate" ? "flag" : props.locked ? "lock" : "hand"}
      />
    )}
  </span>
);

/** A stage by its name, a gate and a checkpoint by the identifier they have. */
const StepName = (props: {
  readonly step: { readonly kind: PlanStep["kind"]; readonly name: string };
}) => {
  const { kind, name } = props.step;
  return (
    <code className="ofs-run-step-name" title={name}>
      {kind === "stage" ? stageName(name) : name}
    </code>
  );
};

const StepBadge = (props: { readonly step: PlanStep }) => {
  const { does, locked } = props.step;
  const { icon, text } = BADGES[does];
  const drawn: RecordIconName | undefined = locked === true ? "lock" : icon;
  return (
    <span className="ofs-run-badge" data-does={does}>
      {drawn !== undefined && <RecordIcon name={drawn} />}
      {text}
    </span>
  );
};

interface Keyed<Step> {
  readonly key: string;
  readonly step: Step;
}

/** Each step with a key of its own: two stages may each have a gate of one name. */
function keyed<Step extends Pick<PlanStep, "kind" | "name">>(
  steps: readonly Step[],
): Keyed<Step>[] {
  const seen = new Map<string, number>();
  return steps.map((step) => {
    const name = `${step.kind}/${step.name}`;
    const before = seen.get(name) ?? 0;
    seen.set(name, before + 1);
    return { key: before === 0 ? name : `${name}/${before}`, step };
  });
}

/** The way from the gate under one choice: each stage, gate and checkpoint, and what becomes of it. */
const PlanList = (props: { readonly steps: readonly PlanStep[] }) => (
  <ol className="ofs-run-steps">
    {keyed(props.steps).map(({ key, step }) => (
      <li key={key} data-does={step.does}>
        <div className="ofs-run-step">
          <StepMark kind={step.kind} hue={step.hue} locked={step.locked} />
          <StepName step={step} />
          <span className="ofs-run-step-words">{step.words}</span>
          <StepBadge step={step} />
        </div>
        {step.sub !== undefined && (
          <div className="ofs-run-step-sub" data-does={step.does}>
            {step.sub}
          </div>
        )}
      </li>
    ))}
  </ol>
);

/** One place the task can be sent to; off, with why, where it cannot be chosen. */
function TargetCard(props: {
  readonly target: RunTarget;
  readonly checked: boolean;
  /** Why it cannot be chosen: the target's own reason, or the reason nobody here may choose. */
  readonly off: string | undefined;
  readonly onChoose: ((id: string) => void) | undefined;
}) {
  const { target, off, onChoose } = props;
  const card = (
    <button
      type="button"
      role="radio"
      className="ofs-run-target"
      aria-checked={props.checked}
      aria-disabled={off === undefined ? undefined : true}
      onClick={off === undefined ? () => onChoose?.(target.id) : undefined}
    >
      <span className="ofs-run-target-line">
        <span className="ofs-run-radio" />
        <span className="ofs-run-target-label" title={target.label}>
          {target.label}
        </span>
        {target.recommended === true && (
          <span className="ofs-run-recommended">Recommended</span>
        )}
      </span>
      <span className="ofs-run-target-sub" title={target.subKnown}>
        {target.sub}
      </span>
      {off !== undefined && <span className="kit-spoken">: {off}</span>}
    </button>
  );
  return off === undefined ? (
    card
  ) : (
    <Tooltip text={off} stays>
      {card}
    </Tooltip>
  );
}

/** How far the answer of a gate sends its task: the places it can stop at, and the way to one. */
export function RunUntil(props: {
  readonly targets: readonly RunTarget[];
  /** The id of the target that is chosen. */
  readonly chosen: string;
  /** One sentence on what the chosen target does. */
  readonly summary: string;
  /** The sentence by its identifiers, as its title. */
  readonly summaryKnown?: string | undefined;
  readonly steps: readonly PlanStep[];
  readonly locked?: RunLocked | undefined;
  readonly onChoose?: ((id: string) => void) | undefined;
}) {
  const { locked } = props;
  return (
    <div role="group" className="ofs-run-until" aria-label="Then run until">
      <div className="ofs-run-until-head">
        <span className="ofs-run-until-title">Then run until</span>
        <span className="ofs-run-until-note">
          How far the task goes before it stops for you again
        </span>
      </div>
      <div className="ofs-run-targets" role="radiogroup" aria-label="Run until">
        {props.targets.map((target) => (
          <TargetCard
            key={target.id}
            target={target}
            checked={target.id === props.chosen}
            off={
              // What nobody here may change stays readable as what the answer does.
              locked !== undefined && target.id !== props.chosen
                ? locked.why
                : target.off
            }
            onChoose={locked === undefined ? props.onChoose : undefined}
          />
        ))}
      </div>
      {locked !== undefined && (
        <div className="ofs-run-locked">
          <p className="ofs-run-locked-why">
            <RecordIcon name="lock" />
            <span>{locked.why}</span>
          </p>
          {locked.command !== undefined && (
            <Command look="quiet" command={locked.command} />
          )}
        </div>
      )}
      <div className="ofs-run-plan">
        <div className="ofs-run-plan-title">What happens next</div>
        <p className="ofs-run-plan-summary" title={props.summaryKnown}>
          {props.summary}
        </p>
        <PlanList steps={props.steps} />
      </div>
      <p className="ofs-run-until-foot">
        <RecordIcon name="link" />
        <span>
          A gate this answer runs past is logged as <b>pre-approved</b>, linked
          to this answer. It is never shown as a person's answer.
        </span>
      </p>
    </div>
  );
}

/** The same box at a gate whose answers take no target: its title at its place, and why. */
export const RunUntilNone = (props: { readonly why: string }) => (
  <div className="ofs-run-until" role="group" aria-label="Then run until">
    <div className="ofs-run-until-head">
      <span className="ofs-run-until-title">Then run until</span>
      <span className="ofs-run-until-note">{props.why}</span>
    </div>
  </div>
);

export interface AheadStep {
  readonly name: string;
  readonly kind: "stage" | "gate" | "checkpoint";
  readonly hue?: StepHue | undefined;
  /** What becomes of it once the task goes on. */
  readonly words: string;
}

/** A task that stopped at the checkpoint its answer sent it to: what it did, and the ways on. */
export const CheckpointCard = (props: {
  /** The id of the card in the page, for a way to it. */
  readonly id?: string | undefined;
  readonly name: string;
  /** When it stopped: "Stopped 4m ago". */
  readonly stopped: string;
  /** The time it stopped, as the title of that. */
  readonly since?: string | undefined;
  /** What the task did on the way, in a sentence or two. */
  readonly children: ReactNode;
  /** Who is looking at it, and what they say. */
  readonly note?: ReactNode;
  readonly stats: readonly {
    readonly label: string;
    readonly value: string;
  }[];
  readonly ahead: readonly AheadStep[];
  /** At the foot: the buttons, the main one last. */
  readonly actions: ReactNode;
  /** Before them, at the start of the foot: another way to answer. */
  readonly beside?: ReactNode;
  /** Under them: what the server said of an answer, or the commands for who may not answer. */
  readonly under?: ReactNode;
}) => (
  <section
    id={props.id}
    className="ofs-checkpoint"
    aria-label={`Reached checkpoint: ${props.name}`}
  >
    <div className="ofs-checkpoint-head">
      <span className="ofs-checkpoint-tile">
        <RecordIcon name="flag" />
      </span>
      <span className="ofs-checkpoint-word">Reached checkpoint</span>
      <code className="ofs-checkpoint-name" title={props.name}>
        {props.name}
      </code>
      <span className="ofs-checkpoint-when" title={props.since}>
        <RecordIcon name="clock" />
        {props.stopped}
      </span>
    </div>
    <div className="ofs-checkpoint-body">
      <p className="ofs-checkpoint-text">{props.children}</p>
      {props.note}
      <dl className="ofs-checkpoint-stats">
        {props.stats.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <div className="ofs-run-plan-title">Still ahead</div>
        {props.ahead.length === 0 ? (
          <p className="ofs-run-plan-summary">No further stage is known.</p>
        ) : (
          <ol className="ofs-run-steps">
            {keyed(props.ahead).map(({ key, step }) => (
              <li key={key}>
                <div className="ofs-run-step">
                  <StepMark kind={step.kind} hue={step.hue} />
                  <StepName step={step} />
                  <span className="ofs-run-step-words" data-long>
                    {step.words}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="ofs-checkpoint-foot">
        <span className="ofs-checkpoint-beside">{props.beside}</span>
        {props.actions}
      </div>
      {props.under}
    </div>
  </section>
);
