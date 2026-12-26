import type { BenchSection } from "../workbench/bench.tsx";
import { Badge } from "./pill.tsx";
import { Button } from "./button.tsx";
import {
  MatchAlone,
  MatchCheck,
  MatchDone,
  MatchMore,
  MatchRow,
  MatchShare,
  type MatchSteps,
  MatchWith,
} from "./match.tsx";
import { StatusPill } from "./pill.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

const nowhere = () => undefined;
const STEPS: MatchSteps = { at: 2, of: 6, before: nowhere, after: nowhere };

const ANSWERS = (
  <>
    <Button>No, it isn't</Button>
    <Button look="primary">Yes, it's finished</Button>
  </>
);

const FOOT = (
  <>
    <span>
      <b>Yes</b> marks it resolved with <code>7c03e9a</code>.
    </span>
    <span>
      <b>No</b> leaves it failed.
    </span>
  </>
);

const WITH = (
  <MatchWith
    where={
      <>
        On main in <code>storefront</code>
      </>
    }
    code="7c03e9a"
    title="Write the index beside the old one"
    about="12 Jan 2026, 09:20 · after this task stopped"
  />
);

const SHARE = (
  <MatchShare
    text="Nearly all of it is on main"
    said="41 of 42 changed lines · 98%"
    share={41 / 42}
  />
);

const PILL = (
  <StatusPill bare state="ok" word="Looks finished" detail="98% of it" />
);

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "match",
    title: "Looks finished",
    states: [
      {
        name: "asked",
        draw: (surface) => (
          <MatchCheck
            title={`This looks finished, on ${surface}`}
            mark={<Badge text="Inbox" />}
            text="Code very like its work landed on main. Is it finished?"
            actions={ANSWERS}
            foot={FOOT}
          >
            {WITH}
            {SHARE}
          </MatchCheck>
        ),
      },
      {
        name: "one of six",
        draw: (surface) => (
          <MatchCheck
            title={`One of six, on ${surface}`}
            steps={STEPS}
            text="Is it finished?"
            actions={ANSWERS}
            foot={FOOT}
          >
            {WITH}
          </MatchCheck>
        ),
      },
      {
        name: "long text",
        draw: (surface) => (
          <MatchCheck
            title={`${UNBROKEN} on ${surface}`}
            steps={STEPS}
            text={LONG}
            actions={ANSWERS}
            foot={LONG}
          >
            <MatchWith
              where={UNBROKEN}
              code="7c03e9a"
              title={UNBROKEN}
              about={LONG}
            />
            <MatchShare text={LONG} said={LONG} share={0.6} />
          </MatchCheck>
        ),
      },
      {
        name: "what became of it",
        draw: (surface) => (
          <StageList label={`What became of it, on ${surface}`}>
            <MatchRow
              good
              text="Looked finished"
              facts={[
                { label: "Commit", value: <code>7c03e9a</code> },
                { label: "On", value: "main" },
                { label: "Matched", value: "98%" },
              ]}
            />
            <MatchRow
              good={false}
              text="Not finished"
              facts={[
                { label: "By", value: "sam" },
                { label: "Said", value: "It is another index." },
              ]}
            />
          </StageList>
        ),
      },
      {
        name: "more of them",
        draw: () => (
          <MatchMore
            text="5 more tasks look finished"
            action={<Button size="row">Check the next one</Button>}
          />
        ),
      },
    ],
  },
  {
    id: "match-alone",
    title: "Looks finished, narrow",
    states: [
      {
        name: "yes",
        draw: (surface) => (
          <MatchDone
            good
            title={`Resolved, on ${surface}`}
            more="5 more in your Inbox"
            actions={<Button look="primary">Next</Button>}
          >
            search-index is marked finished as <code>7c03e9a</code>.
          </MatchDone>
        ),
      },
      {
        name: "no",
        draw: (surface) => (
          <MatchDone
            good={false}
            title={`Not finished, on ${surface}`}
            actions={<Button>Open the task</Button>}
          >
            search-index stays Failed.
          </MatchDone>
        ),
      },
      {
        name: "asked",
        draw: (surface) => (
          <MatchAlone
            marks={PILL}
            steps={STEPS}
            title={`search-index, on ${surface}`}
            text="Code very like its work landed on main. Is it finished?"
            about={WITH}
            share={SHARE}
            refused={null}
            past={{ text: "Open the task", go: nowhere }}
            foot={FOOT}
            actions={ANSWERS}
          >
            {null}
          </MatchAlone>
        ),
      },
    ],
  },
];
