/**
 * One open gate in the inbox: the shared gate card (the question, the permitted answers, the
 * `ofs answer` commands and the note that only a person answers), and under it what a person
 * reads before answering: the task's request in full, the accepted outputs of the gate's stage,
 * the task's commits with their changed paths, and the evidence sheet.
 *
 * The evidence sheet is its own document, served from its own address under its own policy, in
 * a frame with an empty `sandbox` attribute: no script, no same origin, no forms, no navigation.
 */
import type {
  CommitView,
  InboxGateView,
} from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { GateCard } from "../shared/gate-card.tsx";
import { stamp } from "../tasks/time.ts";
import { shortSha } from "./words.ts";

/** Changed paths listed per commit before the rest are counted. */
const PATHS = 12;

/**
 * A block of log text, shown as text. It scrolls when it is long, so it can take the focus: a
 * scrollable region must be reachable with the keyboard.
 */
function LogBlock(props: { readonly label: string; readonly text: string }) {
  return (
    <pre
      tabIndex={0}
      role="group"
      aria-label={props.label}
      data-slot="text-block"
      className="focus-ring m-0 mt-xs max-h-55 overflow-auto rounded-command frame border-line bg-command px-md py-sm font-mono text-sm leading-normal whitespace-pre-wrap break-words"
    >
      {props.text}
    </pre>
  );
}

function Sub(props: { readonly id?: string; readonly children: string }) {
  return (
    <h4
      id={props.id}
      data-slot="gate-detail-title"
      className="m-0 text-sm font-semibold text-ink-2"
    >
      {props.children}
    </h4>
  );
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

function Outputs(props: { readonly gate: InboxGateView }) {
  const { gate } = props;
  const label = `Accepted outputs of stage ${gate.stage}`;
  return (
    <section data-slot="gate-outputs">
      <Sub>{label}</Sub>
      {gate.outputs === null ? (
        <p className="m-0 mt-3xs text-muted">
          The stage has no accepted outputs yet: this gate was asked for during
          the work.
        </p>
      ) : (
        <details data-slot="disclosure" className="mt-3xs">
          <summary
            data-slot="disclosure-summary"
            className="w-fit cursor-pointer text-sm text-ink-2"
          >
            Outputs of visit {gate.outputs.visit}
          </summary>
          <LogBlock label={label} text={json(gate.outputs.outputs)} />
        </details>
      )}
    </section>
  );
}

function CommitItem(props: { readonly commit: CommitView }) {
  const { commit } = props;
  const unlisted = commit.pathCount - commit.paths.length;
  const where =
    commit.stage === undefined
      ? ""
      : ` · stage ${commit.stage}${commit.visit === undefined ? "" : `, visit ${commit.visit}`}`;
  const when = commit.at === undefined ? "" : ` · ${stamp(commit.at)}`;
  return (
    <li data-slot="gate-commit">
      <p className="m-0 text-sm">
        <span className="font-mono font-semibold">
          {shortSha(commit.commit)}
        </span>
        <span className="text-muted">
          {` ${commit.repository}${where} · ${plural(commit.pathCount, "file")}${when}`}
        </span>
      </p>
      <ul className="m-0 mt-3xs pl-lg font-mono text-sm text-ink-2">
        {commit.paths.slice(0, PATHS).map((path) => (
          <li key={path} className="break-all">
            {path}
          </li>
        ))}
        {commit.paths.length > PATHS ? (
          <li className="text-muted">… {commit.paths.length - PATHS} more</li>
        ) : null}
        {unlisted > 0 ? (
          <li className="text-muted">{unlisted} more not listed in the log</li>
        ) : null}
      </ul>
    </li>
  );
}

function Commits(props: { readonly commits: readonly CommitView[] }) {
  return (
    <section data-slot="gate-commits">
      <Sub>{`Commits (${props.commits.length})`}</Sub>
      {props.commits.length === 0 ? (
        <p className="m-0 mt-3xs text-muted">
          The runtime recorded no commit for this task.
        </p>
      ) : (
        <ul className="m-0 mt-3xs grid list-none gap-xs p-0">
          {props.commits.map((commit) => (
            <CommitItem key={commit.commit} commit={commit} />
          ))}
        </ul>
      )}
    </section>
  );
}

function EvidenceSheet(props: { readonly gate: InboxGateView }) {
  const { gate } = props;
  const titleId = `is-${gate.id}`;
  return (
    <section aria-labelledby={titleId} data-slot="evidence">
      <Sub id={titleId}>Evidence sheet</Sub>
      {gate.evidence.sheet ? (
        <>
          <p className="m-0 mt-3xs text-sm text-muted">
            Made by the runtime from this task’s log. It runs no script and
            loads nothing.
          </p>
          <iframe
            sandbox=""
            title={`Evidence sheet of task ${gate.taskId}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            src={`/api/task/${encodeURIComponent(gate.taskId)}/sheet`}
            data-slot="evidence-frame"
            className="mt-xs block h-105 w-full rounded-sm frame border-line bg-surface max-md:h-80"
          />
          <p className="m-0 mt-3xs text-sm text-muted">
            The same sheet as a file:{" "}
            <code className="font-mono">{`ofs evidence ${gate.taskId}`}</code>
          </p>
        </>
      ) : (
        <p className="m-0 mt-3xs text-muted">{gate.evidence.reason}</p>
      )}
    </section>
  );
}

export function OpenGate(props: {
  readonly gate: InboxGateView;
  readonly now: string;
}) {
  const { gate } = props;
  return (
    <div data-slot="inbox-gate" className="grid gap-2xs">
      <GateCard gate={gate} now={props.now} />
      <section
        aria-label={`What gate ${gate.gate} of task ${gate.taskId} is about`}
        data-slot="gate-detail"
        className="grid gap-md rounded-card frame border-line bg-card p-card"
      >
        <p className="m-0 font-mono text-sm text-muted">stage {gate.stage}</p>
        <section data-slot="gate-request">
          <Sub>The request</Sub>
          <LogBlock
            label={`Request of task ${gate.taskId}`}
            text={gate.request === "" ? "(empty request)" : gate.request}
          />
        </section>
        <Outputs gate={gate} />
        <Commits commits={gate.commits} />
        <EvidenceSheet gate={gate} />
      </section>
    </div>
  );
}
