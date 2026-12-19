/**
 * Scorers: one card per scorer of each factory, with its state (validated or not, and why), its
 * pass rate with the number of verdicts behind it, the numbers of its agreement record, and its
 * last verdicts. Every score of a scorer that is not validated carries "unvalidated" beside it:
 * an LLM judge is a measurement only after it agrees with a person's labels.
 */
import type {
  AgreementView,
  ScorerRowView,
  ScoreVerdictView,
} from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { Badge, CountBadge } from "../../kit/badge.tsx";
import { Card, CardHeader, CardTitle } from "../../kit/card.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { ValidationBadge } from "./marks.tsx";
import { NOT_REPORTED, pctText, stamp } from "./measure-format.ts";
import { SubTitle } from "./sub-title.tsx";

/** The agreement record's numbers, in the current page's words. */
export function agreementText(a: AgreementView): string {
  const parts = [
    `Agreement with a person’s labels: ${pctText(a.agreement)} on n=${a.n}`,
    `, kappa ${a.kappa === null ? NOT_REPORTED : a.kappa.toFixed(2)}`,
  ];
  if (a.minSamples !== null || a.minAgreement !== null) {
    parts.push(
      ` · thresholds n >= ${a.minSamples ?? "?"}, agreement >= ${pctText(a.minAgreement)}`,
    );
  }
  if (a.computedAt !== undefined)
    parts.push(` · computed ${stamp(a.computedAt)}`);
  return parts.join("");
}

function VerdictRow(props: {
  readonly verdict: ScoreVerdictView;
  readonly validated: boolean;
}) {
  const { verdict } = props;
  return (
    <li data-slot="verdict" className="frame-t border-line py-xs">
      <p className="m-0 mb-3xs flex flex-wrap items-center gap-x-xs gap-y-3xs text-sm">
        <Badge tone="outline" mono>
          {verdict.label}
        </Badge>
        <span className="text-muted">{verdict.passed ? "pass" : "fail"}</span>
        <span aria-hidden="true" className="text-faint">
          ·
        </span>
        <span className="font-mono text-muted">{verdict.target}</span>
        <span aria-hidden="true" className="text-faint">
          ·
        </span>
        <a
          href={`#/task/${encodeURIComponent(verdict.taskId)}`}
          className="font-mono"
        >
          {verdict.taskId}
        </a>
        <span className="whitespace-nowrap text-muted">
          {stamp(verdict.at)}
        </span>
        <ValidationBadge validated={props.validated} />
      </p>
      <p data-slot="verdict-reason" className="m-0 break-words">
        {verdict.reason === "" ? "(the judge gave no reason)" : verdict.reason}
      </p>
    </li>
  );
}

function ScorerCard(props: { readonly scorer: ScorerRowView }) {
  const { scorer } = props;
  const titleId = `sc-${scorer.factory.id}-${scorer.slug}`;
  const last = scorer.last;
  return (
    <Card labelledBy={titleId}>
      <div
        data-slot="scorer"
        data-scorer={`${scorer.factory.id}/${scorer.slug}`}
      >
        <CardHeader>
          <span className="flex flex-wrap items-baseline gap-x-xs gap-y-3xs">
            <CardTitle id={titleId}>{scorer.name}</CardTitle>
            <span className="font-mono text-sm text-muted">{scorer.slug}</span>
            <span aria-hidden="true" className="text-faint">
              ·
            </span>
            <span className="text-sm text-muted">{scorer.factory.name}</span>
          </span>
          <ValidationBadge validated={scorer.validated} />
        </CardHeader>
        <p
          data-slot="scorer-state"
          className="m-0 mt-3xs mb-sm text-sm break-words text-muted"
        >
          {scorer.state}
        </p>
        <p
          data-slot="scorer-rate"
          className="m-0 flex flex-wrap items-baseline gap-x-xs"
        >
          <span className="text-muted">Pass rate</span>
          <span
            data-slot="scorer-rate-value"
            data-rate={scorer.slug}
            className={
              scorer.passRate === null
                ? "text-muted italic"
                : "text-lg font-semibold tabular-nums"
            }
          >
            {pctText(scorer.passRate)}
          </span>
          <span className="text-sm text-muted">
            {` over ${plural(scorer.verdicts, "verdict")}${scorer.verdicts > 0 ? ` (${scorer.passed} passed)` : ""}`}
          </span>
        </p>
        {scorer.agreement === undefined ? null : (
          <p
            data-slot="scorer-agreement"
            className="m-0 mt-3xs text-sm break-words text-muted"
          >
            {agreementText(scorer.agreement)}
          </p>
        )}
        <SubTitle>
          {last.length > 0
            ? `Last ${plural(last.length, "verdict")}`
            : "Verdicts"}
        </SubTitle>
        {last.length > 0 ? (
          <ul data-slot="verdict-list" className="m-0 list-none p-0">
            {last.map((verdict) => (
              <VerdictRow
                key={`${verdict.taskId} ${verdict.target} ${verdict.at}`}
                verdict={verdict}
                validated={scorer.validated}
              />
            ))}
          </ul>
        ) : (
          <p className="m-0 text-muted">
            No score of this scorer is in the log yet.
          </p>
        )}
      </div>
    </Card>
  );
}

export function Scorers(props: { readonly scorers: readonly ScorerRowView[] }) {
  const { scorers } = props;
  return (
    <section aria-labelledby="measure-scorers" data-slot="measure-scorers">
      <SectionTitle id="measure-scorers">
        Scorers
        <CountBadge count={scorers.length} what="scorers" />
      </SectionTitle>
      <p
        data-slot="measure-note"
        className="m-0 mb-sm max-w-180 text-sm text-muted"
      >
        One row per scorer of each factory. A scorer is a measurement only once
        its judge agrees with a person’s labels: until then every score it made
        carries unvalidated.
      </p>
      {scorers.length > 0 ? (
        <div
          data-slot="scorer-grid"
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] gap-md"
        >
          {scorers.map((scorer) => (
            <ScorerCard
              key={`${scorer.factory.id}/${scorer.slug}`}
              scorer={scorer}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title="No scorer has judged anything yet"
          text="A scorer judges a task that has completed or failed, against the rubric of its own scorer.md."
          commands={["ofs score <task>"]}
        />
      )}
    </section>
  );
}
