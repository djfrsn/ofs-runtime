/**
 * Parts of a stage's definition: its facts (scope, worker, what it runs on, session, limits and
 * the review, proof-plan and evidence settings), its transitions, its checks with their commands
 * and timeouts, and its gates with how each one opens and the answers it permits.
 */
import type { ReactNode } from "react";
import type { MapStageView } from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { Badge } from "../../kit/badge.tsx";
import { type KeyValue, KeyValueList } from "../../kit/key-value.tsx";
import { StagePart } from "./parts.tsx";
import { gateOpening, runsOn } from "./words.ts";

function Mono(props: { readonly children: ReactNode }) {
  return <span className="font-mono">{props.children}</span>;
}

function optionalFacts(stage: MapStageView): KeyValue[] {
  const facts: KeyValue[] = [];
  if (stage.importedFrom !== undefined)
    facts.push({ term: "From", value: <Mono>{stage.importedFrom}</Mono> });
  if (stage.review !== undefined) {
    const author =
      stage.review.author === undefined
        ? ""
        : `, of ${stage.review.author}'s change`;
    facts.push({
      term: "Review",
      value: `a review stage; at most ${stage.review.maxDiffBytes} bytes of diff${author}`,
    });
  }
  if (stage.proofPlan !== undefined)
    facts.push({
      term: "Proof plan",
      value: `returned here; a person approves it at gate ${stage.proofPlan.gate} by answering ${stage.proofPlan.approve.join(" or ")}`,
    });
  if (stage.collectsEvidence === true)
    facts.push({
      term: "Evidence",
      value: "collected in clean checkouts after the checks pass",
    });
  return facts;
}

export function StageFacts(props: { readonly stage: MapStageView }) {
  const { stage } = props;
  const items: KeyValue[] = [
    { term: "Scope", value: <Mono>{stage.scope}</Mono> },
    { term: "Worker", value: <Mono>{stage.worker}</Mono> },
    {
      term: "Runs on",
      value:
        stage.reviewers === undefined ? (
          <Mono>{runsOn(stage)}</Mono>
        ) : (
          <span>
            the reviewer the review policy chooses for each task — see{" "}
            <strong>Who reviews</strong> below
          </span>
        ),
    },
    {
      term: "Session",
      value: (
        <span>
          {stage.session === "inline"
            ? "inline — in the run of the worker that drives the scope"
            : "child — a run of its own"}
          <span className="text-muted">
            {stage.conversation === "fresh"
              ? " · a fresh conversation on every visit"
              : " · one conversation per task and worker"}
          </span>
        </span>
      ),
    },
    {
      term: "Limits",
      value: `at most ${plural(stage.maxVisits, "visit")}, ${plural(stage.maxAttempts, "attempt")} per visit`,
    },
    ...optionalFacts(stage),
  ];
  return (
    <div className="mt-sm">
      <KeyValueList items={items} />
    </div>
  );
}

const LIST = "m-0 mt-xs list-none p-0";
const ROW = "my-2xs flex flex-wrap items-baseline gap-xs break-words";

export function Transitions(props: { readonly stage: MapStageView }) {
  return (
    <StagePart title="Transitions">
      <ul data-slot="map-transitions" className={LIST}>
        {props.stage.to.map((e) => (
          <li key={`${e.to}:${e.when ?? ""}`} className={ROW}>
            <span className="font-mono font-semibold">{e.to}</span>
            <span className="text-muted">
              {e.when === undefined ? "— always" : `when ${e.when}`}
            </span>
          </li>
        ))}
      </ul>
    </StagePart>
  );
}

export function Checks(props: { readonly stage: MapStageView }) {
  const { checks } = props.stage;
  if (checks.length === 0)
    return (
      <p className="m-0 mt-md text-sm text-muted">
        No check runs after this stage.
      </p>
    );
  return (
    <StagePart title={`Checks (${checks.length})`}>
      <ul data-slot="map-checks" className={LIST}>
        {checks.map((c) => (
          <li key={c.name} className={ROW}>
            <span className="font-mono font-semibold">{c.name}</span>
            <code className="font-mono">{c.run}</code>
            <span className="text-sm text-muted">{`${c.timeoutSeconds}s`}</span>
          </li>
        ))}
      </ul>
    </StagePart>
  );
}

export function Gates(props: { readonly stage: MapStageView }) {
  const { gates } = props.stage;
  if (gates.length === 0)
    return (
      <p className="m-0 mt-md text-sm text-muted">No gate on this stage.</p>
    );
  return (
    <StagePart title={`Gates (${gates.length})`}>
      <ul data-slot="map-gates" className={LIST}>
        {gates.map((g) => (
          <li
            key={g.name}
            data-slot="map-gate"
            className="frame-t border-line py-xs break-words first:border-t-0"
          >
            <div className="flex flex-wrap items-center gap-xs">
              <span className="font-mono font-semibold">{g.name}</span>
              <span data-slot="map-gate-opens" className="text-sm text-ink-2">
                {gateOpening(g)}
              </span>
            </div>
            {g.when === undefined ? null : (
              <p className="m-0 mt-3xs text-sm text-muted">{g.when}</p>
            )}
            {g.openIf === undefined ? null : (
              <code className="mt-3xs block font-mono">{g.openIf}</code>
            )}
            <p className="m-0 mt-3xs whitespace-pre-wrap">{g.prompt}</p>
            <div
              data-slot="gate-answers"
              className="mt-3xs flex flex-wrap items-center gap-xs text-sm"
            >
              {g.answers === undefined ? (
                <span>{`Free text: ${g.outputs}`}</span>
              ) : (
                <>
                  <span>Answers:</span>
                  {g.answers.map((a) => (
                    <Badge key={a} tone="outline" mono>
                      {a}
                    </Badge>
                  ))}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </StagePart>
  );
}
