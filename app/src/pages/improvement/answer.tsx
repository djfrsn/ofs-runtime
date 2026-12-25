/**
 * The answer to a proposal of an older version, beside it. It has one answer, dismissing, which a
 * person gives here; taking the change is the reader's own merge, and it cannot be sent back.
 * Who may not dismiss from the page sees why, and the command that does it.
 */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Section, Words } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea } from "../../kit/field.tsx";
import {
  AnswerRefused,
  LockedNote,
  NotBuiltButton,
  OffButton,
} from "../../kit/gate-card.tsx";
import { Stack } from "../../kit/layout.tsx";
import { QuietMark } from "../../kit/record.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { REASON_LIMIT } from "../../../../src/app/act-improve.ts";
import { type Dismissal, dismissCommand, useDismissal } from "./dismiss.ts";
import type { ProposalData } from "./reads.ts";

/** Taking the change: the runtime merges nothing, so it is the reader's own git. */
function Approve({ data }: { readonly data: ProposalData }) {
  const { where, id } = data.proposal;
  const how =
    where.kind === "branch"
      ? `The runtime merges nothing. Read the change with ofs improve diff ${id}, then merge branch ${where.branch} with git. Once its commit is in the current branch, this page says Merged; after a squash or a rebase, dismiss the proposal.`
      : `The runtime merges nothing. Its change is a patch, which ofs improve diff ${id} prints: apply it to the factory's files by hand, then dismiss the proposal.`;
  return (
    <Stack gap="snug">
      <Text text={how} />
      <NotBuiltButton
        look="primary"
        text="Approve and merge"
        about="the runtime merges nothing"
      />
    </Stack>
  );
}

function Reject(props: {
  readonly factory: string;
  readonly id: string;
  readonly dismissal: Dismissal;
}) {
  const { factory, id, dismissal } = props;
  const { locked, sending, refused } = dismissal;
  const [reason, setReason] = useState("");
  const command = dismissCommand({ factory, proposal: id, reason });
  return (
    <Stack gap="snug">
      <Text text="Dismissing marks the record and leaves the branch. Its signals are not counted again." />
      <TextArea
        label="Why (optional)"
        value={reason}
        maxLength={REASON_LIMIT}
        rows={3}
        readOnly={sending}
        onChange={(event) => setReason(event.target.value)}
      />
      {/* The command under the button is the same act: the refusal's own is not drawn twice. */}
      {refused !== undefined && !refused.gone && (
        <AnswerRefused gate={`proposal ${id}`} reason={refused.message} />
      )}
      {locked === undefined ? (
        <Button
          look="primary"
          loading={sending}
          loadingLabel="Rejecting"
          aria-disabled={!dismissal.ready || undefined}
          onClick={() => dismissal.ready && dismissal.send(reason)}
        >
          Reject the proposal
        </Button>
      ) : (
        <OffButton look="primary" text="Reject the proposal" why={locked} />
      )}
      <div>
        <Command look="quiet" command={command} />
        {/* Whether the button does the same is not said before the server said who is here. */}
        {dismissal.ready && (
          <LockedNote
            text={
              locked === undefined
                ? "Or run it in a terminal: it does the same."
                : "Run it in a terminal on the runtime's machine, as a person."
            }
          />
        )}
      </div>
    </Stack>
  );
}

/** What became of a proposal that is answered: there is nothing to answer it by. */
function answeredText(data: ProposalData): string {
  const { proposal, dismissed } = data;
  if (dismissed !== undefined) {
    const why = dismissed.reason ? `: ${dismissed.reason}` : "";
    return `Dismissed by ${dismissed.by || "someone not recorded"}${why}.`;
  }
  if (proposal.state === "merged")
    return "Merged: its commit is in the repository's current branch.";
  if (proposal.state === "refused")
    return "Refused by the runtime. Nothing was kept, so there is nothing to answer.";
  return `It is ${proposal.state}. There is nothing to answer.`;
}

function OpenAnswer(props: {
  readonly data: ProposalData;
  readonly factory: string;
  readonly dismissal: Dismissal;
}) {
  const { data, factory, dismissal } = props;
  const [chosen, setChosen] = useState("approve");
  return (
    <>
      <Text
        look="note"
        text={
          dismissal.locked ??
          // "As you" is true of a person only: not said until the server said who is here.
          `Approving is your own merge with git. Rejecting dismisses the proposal${dismissal.ready ? ", as you" : ""}.`
        }
      />
      <Tabs
        label="Your answer"
        look="segments"
        value={chosen}
        onChange={setChosen}
        items={[
          {
            value: "approve",
            label: "Approve",
            content: <Approve data={data} />,
          },
          {
            value: "back",
            label: "Send back",
            content: null,
            disabled: true,
            hint: "Not for an older proposal",
          },
          {
            value: "reject",
            label: "Reject",
            content: (
              <Reject
                factory={factory}
                id={data.proposal.id}
                dismissal={dismissal}
              />
            ),
          },
        ]}
      />
    </>
  );
}

export function Answer(props: {
  readonly data: ProposalData;
  readonly factory: string;
}) {
  const { data, factory } = props;
  const open = data.proposal.state === "open";
  const dismissal = useDismissal(factory, data.proposal.id);
  return (
    <Section
      title="Your answer"
      look="rows"
      action={
        open &&
        dismissal.locked !== undefined && (
          <QuietMark icon="lock" text="Locked" />
        )
      }
    >
      <Words>
        {open ? (
          <OpenAnswer data={data} factory={factory} dismissal={dismissal} />
        ) : (
          <Text text={answeredText(data)} />
        )}
      </Words>
    </Section>
  );
}
