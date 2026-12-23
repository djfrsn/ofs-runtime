import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import {
  PullCard,
  PullCheckOff,
  PullChecks,
  PullOff,
  PullStack,
} from "./pull-card.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

/** The pull request under the one shown. */
const UNDER = `#${129}`;

const rest = (number: number) => (
  <>
    <PullOff text="Show PR description" about="the pull request's own words" />
    <PullChecks
      title={`CI checks on #${number}`}
      note="not read from the forge"
    >
      <PullCheckOff text="The checks of the pull request, one a row" />
    </PullChecks>
  </>
);

const PULL_CARD_STATES: readonly BenchState[] = [
  {
    name: "opened",
    draw: (surface) => (
      <StageList label={`A pull request, on ${surface}`}>
        <PullCard
          number={132}
          where={
            <>
              example-org/storefront · <code>ofs/t-1</code> → <code>main</code>
            </>
          }
          state="Opened"
          tone="ok"
          url="https://github.com/example-org/storefront/pull/132"
          view="View on GitHub"
        >
          {rest(132)}
        </PullCard>
      </StageList>
    ),
  },
  {
    name: "a draft in a stack, with a title",
    draw: (surface) => (
      <StageList label={`A draft, on ${surface}`}>
        <PullCard
          number={132}
          title="Build the search index at night"
          where={
            <>
              example-org/storefront · <code>ofs/t-1</code> → <code>main</code>
            </>
          }
          state="Draft"
          tone="plain"
          url="https://forge.example.com/storefront/pull/132"
          view="View pull request"
          stack={
            <PullStack
              on={UNDER}
              text="the pull request under it in the stack"
            />
          }
        >
          {rest(132)}
        </PullCard>
      </StageList>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`Long text, on ${surface}`}>
        <PullCard
          number={1320456}
          title={LONG}
          where={
            <>
              {UNBROKEN} · <code>{UNBROKEN}</code> → <code>main</code>
            </>
          }
          state="Updated"
          tone="ok"
          url="https://github.com/example-org/storefront/pull/1320456"
          view="View on GitHub"
          stack={<PullStack on={UNDER} text={LONG} />}
        >
          {rest(1320456)}
        </PullCard>
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "pull-card", title: "Pull request card", states: PULL_CARD_STATES },
];
