/**
 * What happened to a proposal, newest first, as its record says it; and the cards of the design
 * the runtime keeps no record for, each in its place and off.
 */
import type { ReactNode } from "react";
import { Button } from "../../kit/button.tsx";
import { Section, Words } from "../../kit/card.tsx";
import { Checkbox } from "../../kit/choice.tsx";
import { agoText } from "../../kit/format.ts";
import { NotBuiltButton } from "../../kit/gate-card.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { type Step, StepList } from "../../kit/steps.tsx";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import type { DetailData, ProposalData } from "./reads.ts";
import { many } from "./words.ts";

const ago = (at: string, now: string) => {
  if (at === "") return "time not recorded";
  const text = agoText(at, now);
  return /^\d/.test(text) ? `${text} ago` : text;
};

const parts = (...all: (string | false | undefined)[]) =>
  all
    .filter((one) => one !== false && one !== undefined && one !== "")
    .join(" · ");

function stepsOf(
  data: ProposalData,
  detail: DetailData | null | undefined,
  now: string,
): Step[] {
  const { proposal, dismissed, session, refusals } = data;
  const steps: Step[] = [];
  if (dismissed !== undefined)
    steps.push({
      id: "dismissed",
      icon: "close",
      title: "Dismissed",
      note: parts(
        dismissed.by || "someone not recorded",
        ago(dismissed.at, now),
        dismissed.reason,
      ),
    });
  if (proposal.state === "merged")
    steps.push({
      id: "merged",
      icon: "branch",
      tone: "ok",
      title: "Merged",
      note: "Its commit is in the repository's current branch. Who merged it, and when, is not recorded.",
    });
  if (proposal.state === "refused")
    steps.push({
      id: "refused",
      icon: "close",
      tone: "fail",
      title: "Refused by the runtime",
      note: `${many(refusals.length, "turn")} refused; nothing was kept`,
    });
  else if (proposal.where.kind !== "none")
    steps.push({
      id: "proposed",
      icon: "code",
      title: "Proposed",
      note: parts(
        session.worker,
        detail != null &&
          detail.turns > 0 &&
          `in ${many(detail.turns, "turn")}`,
        refusals.length > 0 && `${many(refusals.length, "turn")} refused`,
      ),
    });
  steps.push({
    id: "started",
    icon: "play",
    title: "Started",
    note: parts(
      data.by || "someone not recorded",
      data.channel !== "" &&
        (data.interactive ? "at a terminal" : "not at a terminal"),
      ago(proposal.createdAt, now),
    ),
  });
  return steps;
}

export const History = (props: {
  readonly data: ProposalData;
  readonly detail: DetailData | null | undefined;
  readonly now: string;
}) => (
  <Section title="History" look="rows">
    <Words>
      <StepList
        label="What happened to the proposal, newest first"
        steps={stepsOf(props.data, props.detail, props.now)}
      />
    </Words>
  </Section>
);

/** A card of the design that keeps its place: what it would hold, and why it holds nothing. */
const NotBuilt = (props: {
  readonly title: string;
  readonly button: string;
  readonly about: string;
  readonly why: string;
  readonly children?: ReactNode;
}) => (
  <Section
    title={props.title}
    look="rows"
    beside={<span className="kit-spoken">: not built yet</span>}
    action={
      <Tooltip text="Not built yet">
        <Button size="row" aria-disabled>
          {props.button}
          <span className="kit-spoken">: {props.about}</span>
        </Button>
      </Tooltip>
    }
    foot={<Text look="note" text={`Not built yet. ${props.why}`} />}
  >
    {props.children}
  </Section>
);

/** For a proposal that waits: the request it came from, and the tasks its merge would hold. */
export const NotBuiltOpen = () => (
  <>
    <NotBuilt
      title="Request"
      button="Open the request"
      about="that a person approved before the change was made"
      why="A proposal is started by a command and makes its change in one session: no request is approved before it."
    />
    <NotBuilt
      title="Tasks the merge holds"
      button="Send back to the task"
      about="that makes the change"
      why="The runtime merges nothing and starts no task for a proposal, so it holds none while a change is taken."
    >
      <Words>
        <Stack gap="snug">
          <Checkbox
            label="Move the held tasks onto the new definition after merging"
            disabled
          />
          <Row gap="small">
            <NotBuiltButton
              look="primary"
              text="Merge"
              about="the proposal's change"
            />
            <NotBuiltButton text="Reject" about="while tasks are held" />
          </Row>
        </Stack>
      </Words>
    </NotBuilt>
  </>
);

/** For a proposal that was merged: what was measured before and after. */
export const NotBuiltMerged = () => (
  <NotBuilt
    title="Before and after"
    button="Open Metrics"
    about="for the tasks before and after the change"
    why="The record does not say when the change became the factory's definition, so the tasks before and after it cannot be told apart."
  />
);
