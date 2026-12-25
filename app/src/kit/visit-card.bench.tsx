import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import { RanOn } from "./agent-mark.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  AllowedLine,
  CardLink,
  CheckLine,
  CheckRun,
  CommitLine,
  DeniedCard,
  LoadedText,
  MiniFold,
  ReviewedLine,
  ShowText,
  TurnLine,
  VisitCard,
  VisitFold,
  VisitNote,
} from "./visit-card.tsx";

/** A text that would be markup if it were drawn as that. */
const OUTPUT =
  "1 failing\n<script>window.reached = true</script>\n  at Notifications.test.tsx:41";

function Shown(props: { of: string; from: boolean; note?: string }) {
  const [shown, setShown] = useHeld(props.from);
  return (
    <CheckRun
      label="attempt 1"
      passed={false}
      words="failed · exit 1"
      detail="41s"
      action={
        <ShowText
          text={shown ? "Hide output" : "Show output"}
          shown={shown}
          onClick={() => setShown(!shown)}
          of={props.of}
        />
      }
    >
      {shown && (
        <LoadedText
          label={`Output of ${props.of}`}
          text={props.note === undefined ? OUTPUT : undefined}
          note={props.note}
        />
      )}
    </CheckRun>
  );
}

const card = (surface: string, shown: boolean) => (
  <VisitCard
    label={`What the visit did${shown ? ", a text shown" : ""}, on ${surface}`}
  >
    <VisitFold title="Checks" count={2} beside="passed · 1 retry" open>
      <CheckLine
        passed
        command="npm test"
        words="Passed after failing once"
        beside="tried twice · 1m 25s"
      >
        <Shown of={`npm test, attempt 1, on ${surface}`} from={shown} />
        <CheckRun label="attempt 2" passed words="passed" detail="44s" />
      </CheckLine>
      <CheckLine
        passed
        command="npx eslint ."
        words="Passed"
        beside="tried once · 6s"
      />
      <CheckLine
        passed={false}
        command="npm audit"
        words="Failed"
        beside="tried once · 2s"
      />
    </VisitFold>
    <VisitFold
      title="Permissions"
      count={24}
      beside="1 denied · 23 allowed"
      open
    >
      <DeniedCard
        what="bash: npm install @example/push-notifications"
        command="npm install @example/push-notifications"
        at="09:49:30"
        note="Why it was denied is not kept."
      />
      <MiniFold title="23 allowed requests">
        <AllowedLine count="12×" what="read" />
        <AllowedLine what="bash: npm test" command="npm test" at="09:46:50" />
      </MiniFold>
      <CardLink text="Permission rules for this factory" to="#blueprint" />
    </VisitFold>
    <VisitFold title="Commits" count={2} open>
      <CommitLine
        commit="5d0b8f1"
        text="src/settings/Notifications.tsx, src/flags.ts"
        beside="example-org/storefront · 2 files"
      />
      <VisitNote text="How many lines each commit changed is not kept." />
    </VisitFold>
    <VisitFold title="Turns" count={3} beside="414k in / 38k out · $0.62">
      <TurnLine
        label="attempt 1"
        text="the stage's work · 27 tool calls"
        beside="3m 27s"
      />
    </VisitFold>
    <ReviewedLine
      why={
        <MiniFold title="Why this reviewer">
          <VisitNote text="A model of another family than the one that wrote the change." />
        </MiniFold>
      }
      link={<CardLink text="Open review" to="#review" end />}
    >
      Reviewed at <code>review</code> by{" "}
      <RanOn adapter="codex" model="gpt-5.6-luna" />
    </ReviewedLine>
  </VisitCard>
);

const STATES: readonly BenchState[] = [
  { name: "card", draw: (surface) => card(surface, false) },
  { name: "card, a text shown", draw: (surface) => card(surface, true) },
  {
    name: "text: asked for, not kept",
    draw: (surface) => (
      <VisitCard label={`Texts that are not there, on ${surface}`}>
        <VisitFold title="Checks" count={2} open>
          <CheckLine
            passed={false}
            command="npm test"
            words="Failed"
            beside="tried twice"
          >
            <Shown
              of={`a text being read, on ${surface}`}
              from
              note="Reading the output"
            />
            <Shown
              of={`a text not kept, on ${surface}`}
              from
              note="This output is not kept by this server."
            />
          </CheckLine>
        </VisitFold>
      </VisitCard>
    ),
  },
  {
    name: "nothing in it",
    draw: (surface) => (
      <VisitCard label={`An empty visit, on ${surface}`}>
        <VisitFold title="Checks" count={0} open>
          <VisitNote text="This stage has no checks." />
        </VisitFold>
        <VisitFold title="Commits" count={0}>
          <VisitNote text="Nothing was committed." />
        </VisitFold>
      </VisitCard>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <VisitCard label={`Long, on ${surface}`}>
        <VisitFold title={LONG} count={123456} beside={LONG} open>
          <CheckLine
            passed={false}
            command={UNBROKEN}
            words={LONG}
            beside={LONG}
          >
            <CheckRun
              label="attempt 12"
              passed={false}
              words={LONG}
              detail={UNBROKEN}
            />
          </CheckLine>
          <DeniedCard what={UNBROKEN} at="09:49:30" note={LONG} />
          <CommitLine commit="5d0b8f1" text={UNBROKEN} beside={LONG} />
          <TurnLine label="attempt 1" text={LONG} beside={LONG} />
        </VisitFold>
        <ReviewedLine link={<CardLink text="Open review" to="#review" end />}>
          Reviewed at <code>{UNBROKEN}</code> by <code>{UNBROKEN}</code>
        </ReviewedLine>
      </VisitCard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "visit-card", title: "VisitCard", states: STATES },
];
