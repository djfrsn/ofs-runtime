/** The validation of one scorer: agreement on the tasks it failed first, and what it is bound to. */
import { ModelWords } from "../../kit/agent-mark.tsx";
import { dateWords, percentWords } from "../../kit/board-words.ts";
import { Fact, Facts } from "../../kit/facts.tsx";
import { Grid, Item } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Panel } from "../../kit/panel.tsx";
import { ScoreKpi } from "../../kit/score-kpi.tsx";
import { placeOf, useNarrow } from "../../shell/places.ts";
import { ofWords, shareWords } from "./figures.ts";
import type { AgreementData, ScorerData } from "./reads.ts";

function recordFacts({ agreement, config }: ScorerData): string[] {
  if (agreement === undefined) return [];
  const { n, kappa, models, computedAt } = agreement;
  const judged = models.map((one) => `${one.model} (${one.n})`).join(", ");
  return [
    kappa === null ? "" : `Kappa ${kappa.toFixed(2)}`,
    `${n} ${n === 1 ? "label" : "labels"}`,
    `Bound to ${config === undefined ? "its rubric" : `rubric ${config.rubricDigest.slice(0, 6)}`} and the judge's model ${judged}; changing either ends its validation`,
    `Computed ${dateWords(computedAt)}`,
  ].filter((fact) => fact !== "");
}

/** One side of the record: how often a person is on the judge's side there, and the count. */
const SideKpi = (props: {
  readonly label: string;
  readonly side: AgreementData["failed"] | undefined;
}) => (
  <ScoreKpi
    label={props.label}
    value={props.side === undefined ? null : shareWords(props.side)}
    note={
      props.side === undefined
        ? "No labels compared yet"
        : `${ofWords(props.side)} agree with you`
    }
    small
  />
);

function sameNote({ slug, sameTwice, rubricUnclear }: ScorerData): string {
  if (sameTwice === undefined) return `Not asked: ofs score repeat ${slug}`;
  if (rubricUnclear)
    return "Its rubric is unclear: change it before you label more";
  return sameTwice.n < sameTwice.of
    ? `Stopped before the end of ${sameTwice.of}: ofs score repeat ${slug}`
    : "Judged again in a new conversation";
}

export function ValidationCard(props: {
  readonly factory: string;
  readonly scorer: ScorerData;
}) {
  const { factory, scorer } = props;
  const narrow = useNarrow();
  const { agreement, sameTwice } = scorer;
  return (
    <Panel
      title="Validation"
      action={
        <Facts look="note">
          <Fact
            state={scorer.validated ? "ok" : "warn"}
            label={scorer.validated ? "validated" : "unvalidated"}
          />
          {agreement !== undefined && (
            <Fact label={`${ofWords(agreement.failed)} on tasks it failed`} />
          )}
          <Link
            text="Label its tasks"
            to={{
              kind: "inside",
              path: placeOf(factory, "scorers", scorer.slug, "label"),
            }}
            small
          />
        </Facts>
      }
      under={`Whether ${scorer.slug} agrees with you. Nearly all work passes, so the tasks it failed are what count: ${percentWords(scorer.minAgreement)} agreement on them is needed.`}
      foot={
        <>
          {agreement === undefined ? (
            <span>No agreement record on the judge as it is now</span>
          ) : (
            recordFacts(scorer).map((fact) => (
              <span key={fact}>
                <ModelWords text={fact} />
              </span>
            ))
          )}
          {scorer.reason !== undefined && (
            <span data-line>{`Not validated: ${scorer.reason}`}</span>
          )}
        </>
      }
    >
      <Grid columns={narrow ? 1 : 3}>
        <Item>
          <SideKpi label="On tasks it failed" side={agreement?.failed} />
        </Item>
        <Item>
          <SideKpi label="On tasks it passed" side={agreement?.passed} />
        </Item>
        <Item>
          <ScoreKpi
            label="Same label twice"
            value={
              sameTwice === undefined
                ? null
                : `${sameTwice.same} of ${sameTwice.n}`
            }
            note={sameNote(scorer)}
            small
          />
        </Item>
      </Grid>
    </Panel>
  );
}
