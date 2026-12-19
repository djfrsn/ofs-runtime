/**
 * One open gate in the inbox: one shared gate card, its question a level 3 heading and its stage
 * in the meta line, holding the question, the permitted answers, the `ofs answer` commands and
 * the note that only a person answers, and then what a person reads before answering: the task's
 * request in full, the accepted outputs of the gate's stage, the task's commits with their
 * changed paths, and the evidence sheet.
 *
 * The evidence sheet is its own document, served from its own address under its own policy, in
 * a frame with an empty `sandbox` attribute: no script, no same origin, no forms, no navigation.
 */
import type { ReactNode } from "react";
import type {
  CommitView,
  InboxGateView,
} from "../../../../src/ui/server/api-types.ts";
import { plural, shaPrefix, stamp } from "../../format.ts";
import {
  Disclosure,
  SectionTitle,
  TextBlock,
  Verbatim,
} from "../../kit/text.tsx";
import { GateCard } from "../shared/gate-card.tsx";

/** Changed paths listed per commit before the rest are counted. */
const PATHS = 12;

/** The heading of one part of what a person reads before answering. */
function Sub(props: { readonly children: ReactNode }) {
  return (
    <SectionTitle level={4} slot="gate-detail-title">
      {props.children}
    </SectionTitle>
  );
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

function Outputs(props: { readonly gate: InboxGateView }) {
  const { gate } = props;
  return (
    <section data-slot="gate-outputs">
      <Sub>
        <span>
          Accepted outputs of stage <Verbatim>{gate.stage}</Verbatim>
        </span>
      </Sub>
      {gate.outputs === null ? (
        <p className="m-0 mt-3xs text-muted">
          The stage has no accepted outputs yet: this gate was asked for during
          the work.
        </p>
      ) : (
        <Disclosure summary={`Outputs of visit ${gate.outputs.visit}`}>
          <TextBlock
            mono
            height="short"
            label={`Accepted outputs of stage ${gate.stage}`}
          >
            {json(gate.outputs.outputs)}
          </TextBlock>
        </Disclosure>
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
          {shaPrefix(commit.commit)}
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
      <SectionTitle id={titleId} level={4} slot="gate-detail-title">
        Evidence sheet
      </SectionTitle>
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
    <GateCard gate={gate} now={props.now} showStage level={3}>
      <section
        aria-label={`What gate ${gate.gate} of task ${gate.taskId} is about`}
        data-slot="gate-detail"
        className="mt-md grid gap-2xs frame-t border-line pt-2xs"
      >
        <section data-slot="gate-request">
          <Sub>The request</Sub>
          <TextBlock
            mono
            height="short"
            label={`Request of task ${gate.taskId}`}
          >
            {gate.request === "" ? "(empty request)" : gate.request}
          </TextBlock>
        </section>
        <Outputs gate={gate} />
        <Commits commits={gate.commits} />
        <EvidenceSheet gate={gate} />
      </section>
    </GateCard>
  );
}
