import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { PullCard, PullStack } from "./pull-card.tsx";
import type { ShownPull } from "./pull-mark.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

/** The pull request under the one shown. */
const UNDER = `#${129}`;

const PULL: ShownPull = {
  number: 132,
  state: "open",
  url: "https://github.com/example-org/storefront/pull/132",
};

const PULL_CARD_STATES: readonly BenchState[] = [
  {
    name: "opened",
    draw: (surface) => (
      <StageList label={`A pull request, on ${surface}`}>
        <PullCard
          pull={PULL}
          where={
            <>
              example-org/storefront · <code>ofs/t-1</code> → <code>main</code>
            </>
          }
          url="https://github.com/example-org/storefront/pull/132"
          view="View on GitHub"
        />
      </StageList>
    ),
  },
  {
    name: "a draft in a stack, with a title",
    draw: (surface) => (
      <StageList label={`A draft, on ${surface}`}>
        <PullCard
          pull={{
            ...PULL,
            state: "draft",
            title: "Build the search index at night",
          }}
          where={
            <>
              example-org/storefront · <code>ofs/t-1</code> → <code>main</code>
            </>
          }
          url="https://forge.example.com/storefront/pull/132"
          view="View pull request"
          stack={
            <PullStack
              on={UNDER}
              text="the pull request under it in the stack"
            />
          }
        />
      </StageList>
    ),
  },
  {
    name: "merged",
    draw: (surface) => (
      <StageList label={`A merged one, on ${surface}`}>
        <PullCard
          pull={{
            ...PULL,
            state: "merged",
            title: "Build the search index at night",
          }}
          where={<code>ofs/t-1</code>}
          url="https://github.com/example-org/storefront/pull/132"
          view="View on GitHub"
        />
      </StageList>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`Long text, on ${surface}`}>
        <PullCard
          pull={{ ...PULL, number: 1_320_456, title: LONG }}
          where={
            <>
              {UNBROKEN} · <code>{UNBROKEN}</code> → <code>main</code>
            </>
          }
          url="https://github.com/example-org/storefront/pull/1320456"
          view="View on GitHub"
          stack={<PullStack on={UNDER} text={LONG} />}
        />
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "pull-card", title: "Pull request card", states: PULL_CARD_STATES },
];
