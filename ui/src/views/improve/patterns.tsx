/**
 * The report: the candidates, then the other patterns, as `ofs improve --report` orders them.
 * A factory with no signal (or none left to count) and one with no candidate say so, with the
 * rule and the command that prints the same report in a terminal: no pattern is invented.
 */
import type {
  ImprovePatternView,
  ImproveResponse,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { CountBadge } from "../../kit/badge.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { PatternCard } from "./pattern-card.tsx";

function PatternSection(props: {
  readonly id: string;
  readonly title: string;
  readonly patterns: readonly ImprovePatternView[];
  readonly emptyText: string;
  readonly onProposal: (id: string) => void;
}) {
  return (
    <section aria-labelledby={props.id} data-slot="pattern-section">
      <SectionTitle id={props.id}>
        {props.title}
        <CountBadge count={props.patterns.length} what="patterns" />
      </SectionTitle>
      {props.patterns.length === 0 ? (
        <p className="m-0 text-muted">{props.emptyText}</p>
      ) : (
        <div
          data-slot="pattern-grid"
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-sm"
        >
          {props.patterns.map((pattern) => (
            <PatternCard
              key={pattern.id}
              pattern={pattern}
              onProposal={props.onProposal}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function NoSignal(props: { readonly data: ImproveResponse }) {
  const { data } = props;
  const used = data.excluded.used;
  const why =
    used > 0
      ? `Every signal of this factory belongs to a proposal somebody merged or dismissed (${plural(used, "signal")}), so none is counted again.`
      : "A signal is one event of the log that says something went wrong: a failed check, a kickback, a denied permission, an error. There is none yet.";
  return (
    <EmptyState
      title={
        used > 0
          ? "No signal is left to count in this factory"
          : "No signal in this factory yet"
      }
      text={`${why} ${data.candidateRule} The same report, in your terminal:`}
      commands={[`ofs improve --report --factory ${data.factory.name}`]}
    />
  );
}

export function Patterns(props: {
  readonly data: ImproveResponse;
  readonly onProposal: (id: string) => void;
}) {
  const { data } = props;
  if (data.signals === 0) return <NoSignal data={data} />;
  const candidates = data.patterns.filter((p) => p.candidate);
  const others = data.patterns.filter((p) => !p.candidate);
  return (
    <>
      {candidates.length === 0 ? (
        <EmptyState
          title="No candidate yet"
          text={`${plural(data.signals, "signal")} counted in ${plural(data.patterns.length, "pattern")}, and none of them repeats often enough to propose a change for. ${data.candidateRule} The same report, in your terminal:`}
          commands={[`ofs improve --report --factory ${data.factory.name}`]}
        />
      ) : (
        <PatternSection
          id="improve-candidates"
          title="Candidates"
          patterns={candidates}
          emptyText="No pattern reaches the thresholds."
          onProposal={props.onProposal}
        />
      )}
      <PatternSection
        id="improve-others"
        title="Other patterns"
        patterns={others}
        emptyText="Every pattern of this factory is a candidate."
        onProposal={props.onProposal}
      />
    </>
  );
}
