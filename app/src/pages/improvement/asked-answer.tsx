/**
 * The answer to a proposal that is a task: approve it, which starts the task that makes the change
 * with the request as it stands or as the reader changed it; send it back with a note; or reject it
 * with a reason. It is the answer of the task's gate, sent as every other. Who may not answer sees
 * why, and the command that does it.
 */
import { type ReactNode, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Section, Words } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea } from "../../kit/field.tsx";
import { AnswerRefused, LockedNote, OffButton } from "../../kit/gate-card.tsx";
import { Stack } from "../../kit/layout.tsx";
import { QuietMark } from "../../kit/record.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { type GateAnswer, useGateAnswer } from "../task/answer.ts";
import { answerCommand } from "../task/commands.ts";
import type { AskedData } from "./reads.ts";

type Choice = "approve" | "send-back" | "reject";

/** One of the answers: what it does, its words, and the button or the command that gives it. */
function Give(props: {
  readonly acting: GateAnswer;
  readonly gate: string;
  readonly choice: Choice;
  readonly button: string;
  readonly about: string;
  /** The note or the reason; undefined for an answer that needs none. */
  readonly text?: string;
  readonly request?: string | undefined;
  /** Why it cannot be sent as it stands. */
  readonly missing?: string | undefined;
  readonly children?: ReactNode;
}) {
  const { acting, gate, choice, button, about, text = "", request } = props;
  const { rights, sending, refused } = acting;
  const off =
    rights === undefined
      ? ""
      : rights.may
        ? props.missing
        : "This control room cannot answer this proposal";
  return (
    <Stack gap="snug">
      <Text text={about} />
      {props.children}
      {refused !== undefined && !refused.gone && (
        <AnswerRefused gate={`proposal ${gate}`} reason={refused.message} />
      )}
      {off === undefined ? (
        <Button
          look="primary"
          loading={sending}
          loadingLabel="Sending"
          onClick={() =>
            acting.send({
              choice,
              ...(text.trim() !== "" && { text }),
              ...(request !== undefined && { request }),
            })
          }
        >
          {button}
        </Button>
      ) : (
        <OffButton look="primary" text={button} why={off} />
      )}
      {rights?.may === false && (
        <div>
          <Command
            look="quiet"
            command={answerCommand(`ofs answer ${gate} ${choice}`, text)}
          />
          <LockedNote text={rights.reason} />
        </div>
      )}
    </Stack>
  );
}

type Form = {
  readonly acting: GateAnswer;
  readonly gate: string;
  readonly data: AskedData;
};

function Approve({ acting, gate, data }: Form) {
  const proposed = data.versions.at(-1)?.request ?? "";
  const [changed, setChanged] = useState<string>();
  if (data.versions.at(-1)?.kind === "machine")
    return (
      <Give
        acting={acting}
        gate={gate}
        choice="approve"
        button="Mark done"
        about="Do it on this machine first. Marking it done is only recorded: it starts no task."
      />
    );
  return (
    <Give
      acting={acting}
      gate={gate}
      choice="approve"
      button="Approve and start the task"
      about={`Starts a task in ${data.factory.name} with this request. You review its change there before anything merges.`}
      request={changed}
      missing={changed?.trim() === "" ? "The task needs a request" : undefined}
    >
      {acting.rights?.may === true &&
        (changed === undefined ? (
          <div>
            <Button look="link" onClick={() => setChanged(proposed)}>
              Change the request first
            </Button>
          </div>
        ) : (
          <>
            <TextArea
              label="The request of the task"
              rows={8}
              value={changed}
              readOnly={acting.sending}
              onChange={(event) => setChanged(event.target.value)}
              hint="The proposed one stays on record beside yours."
            />
            <div>
              <Button look="link" onClick={() => setChanged(undefined)}>
                Use the proposed one
              </Button>
            </div>
          </>
        ))}
    </Give>
  );
}

function WithText(
  props: Form & {
    readonly choice: "send-back" | "reject";
    readonly label: string;
    readonly button: string;
    readonly about: string;
    readonly missing: string;
  },
) {
  const { label, missing, ...rest } = props;
  const [text, setText] = useState("");
  return (
    <Give
      {...rest}
      text={text}
      missing={text.trim() === "" ? missing : undefined}
    >
      <TextArea
        label={label}
        rows={3}
        value={text}
        readOnly={props.acting.sending}
        onChange={(event) => setText(event.target.value)}
      />
    </Give>
  );
}

function OpenAnswer({ gate, data }: Omit<Form, "acting">) {
  const acting = useGateAnswer(
    { id: gate },
    { id: data.proposal.id, factory: data.factory },
  );
  const [chosen, setChosen] = useState("approve");
  const form = { acting, gate, data };
  return (
    <Section
      title="Your answer"
      look="rows"
      action={
        acting.rights?.may === false && <QuietMark icon="lock" text="Locked" />
      }
    >
      <Words>
        <Tabs
          label="Your answer"
          look="segments"
          value={chosen}
          onChange={setChosen}
          items={[
            {
              value: "approve",
              label:
                data.versions.at(-1)?.kind === "machine" ? "Done" : "Approve",
              content: <Approve {...form} />,
            },
            {
              value: "send-back",
              label: "Send back",
              content: (
                <WithText
                  {...form}
                  choice="send-back"
                  label="What to change"
                  button="Send it back"
                  about="The same agent reads your note and proposes again."
                  missing="Say what to change"
                />
              ),
            },
            {
              value: "reject",
              label: "Reject",
              content: (
                <WithText
                  {...form}
                  choice="reject"
                  label="Why"
                  button="Reject the proposal"
                  about="Its problems are not counted again. The agent of the next proposal on the same problems is given your reason."
                  missing="Say why"
                />
              ),
            },
          ]}
        />
      </Words>
    </Section>
  );
}

/** Where a proposal that waits for no answer stands. */
const STANDS: ReadonlyMap<string, string> = new Map([
  [
    "proposing",
    "The agent is at work. When it has proposed something, you answer it here.",
  ],
  [
    "waiting",
    "Its task waits for you at another gate. Open the task to answer there.",
  ],
  ["sent-back", "You sent it back. The agent is at work on your note."],
  ["rejected", "Rejected."],
  ["in-flight", "Approved. Its task makes the change."],
  ["at-gate", "Approved. Its task waits for your answer at a gate."],
  ["merged", "Approved, and its change is merged."],
  ["completed", "Approved, and its task is completed."],
  ["done", "You marked it done."],
  [
    "nothing",
    "There is nothing to answer: the problems have nothing in common.",
  ],
  ["ended", "Its task ended without a result. The problems are counted again."],
]);

export function AskedAnswer({ data }: { readonly data: AskedData }) {
  const { gateId, proposal } = data;
  // Of each version anew: what was typed for one is not sent for the next.
  if (gateId !== undefined)
    return <OpenAnswer key={gateId} gate={gateId} data={data} />;
  return (
    <Section title="Your answer" look="rows">
      <Words>
        <Text text={STANDS.get(proposal.state) ?? `It is ${proposal.state}.`} />
      </Words>
    </Section>
  );
}
