/**
 * The polls of one automation, newest first: when each ran, what its command came to, how many
 * items it saw and which tasks it started. A row that has more to say opens in place: why it
 * failed and the end of its command's output, whole and as plain text, and each item it started,
 * refused, held or found claimed.
 */
import { OutsideText } from "../../kit/automation-card.tsx";
import { Button } from "../../kit/button.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Panel } from "../../kit/panel.tsx";
import {
  RowFact,
  RowFacts,
  Rows,
  type RowsColumn,
  type RowsRow,
} from "../../kit/rows.tsx";
import { Hint } from "../../kit/text.tsx";
import { taskAddress } from "../../shell/address.ts";
import { MOST_POLLS, type OneData, type PollData } from "./reads.ts";
import { clockWords, everyWords, pollsWords, tasksWords } from "./words.ts";

const POLLS: readonly RowsColumn[] = [
  { id: "time", label: "Time", share: 12 },
  { id: "result", label: "Result", share: 34 },
  { id: "items", label: "Items seen", share: 14, end: true },
  { id: "new", label: "New", share: 9, end: true },
  { id: "started", label: "Tasks started" },
];

/** What a poll says besides its numbers; undefined for one that says nothing more. */
function More(props: { readonly factory: string; readonly poll: PollData }) {
  const { factory, poll } = props;
  const { started, refused, held, skipped, claims } = poll;
  return (
    <Stack gap="small">
      {poll.reason !== undefined && (
        <OutsideText label="Why the poll failed" text={poll.reason} />
      )}
      {poll.output !== undefined && poll.output !== "" && (
        <OutsideText
          label="The end of the command's output"
          text={poll.output}
        />
      )}
      {started.map(({ key, taskId, title, status }) => (
        <RowFacts key={taskId}>
          <RowFact label="Started for" value={key} mono />
          <Link
            small
            text={title ?? taskId}
            to={{ kind: "inside", path: taskAddress(factory, taskId) }}
          />
          {status !== undefined && <RowFact label="now" value={status} />}
        </RowFacts>
      ))}
      {refused.map(({ key, reason }) => (
        <RowFacts key={key}>
          <RowFact label="Refused" value={key} mono after={`· ${reason}`} />
        </RowFacts>
      ))}
      {held.length > 0 && (
        <RowFacts>
          <RowFact label="Held for a later poll" value={held.join(", ")} mono />
        </RowFacts>
      )}
      {skipped.map(({ key, by }) => (
        <RowFacts key={key}>
          <RowFact
            label="Claimed elsewhere"
            value={key}
            mono
            after={`· by ${by}`}
          />
        </RowFacts>
      ))}
      {claims !== undefined && (
        <RowFacts>
          <RowFact label="Claims renewed" value={String(claims.renewed)} />
          <RowFact label="ended" value={String(claims.ended)} />
          <RowFact label="lost" value={String(claims.lost)} />
          {claims.problems.map(({ key, reason }) => (
            <RowFact
              key={key}
              label="Not settled"
              value={key}
              mono
              after={`· ${reason}`}
            />
          ))}
        </RowFacts>
      )}
    </Stack>
  );
}

const saysMore = (poll: PollData) =>
  poll.result === "failed" ||
  poll.started.length + poll.refused.length > 0 ||
  poll.held.length + poll.skipped.length > 0 ||
  poll.claims !== undefined;

function startedWords({ started }: PollData): string | undefined {
  const [first] = started;
  if (first === undefined) return undefined;
  const keys =
    started.length > 2
      ? `${first.key} and ${started.length - 1} more`
      : started.map(({ key }) => key).join(", ");
  return `${tasksWords(started.length)} · ${keys}`;
}

function pollRow(factory: string, poll: PollData, now: string): RowsRow {
  const failed = poll.result === "failed";
  const exit = poll.exitCode === null ? "no exit" : `exit ${poll.exitCode}`;
  return {
    id: poll.at,
    cells: {
      time: { text: clockWords(poll.at, now), mono: true },
      result: failed
        ? {
            text: exit,
            state: "fail",
            bare: true,
            why: poll.reason ?? "The poll failed",
            under: {
              text:
                poll.reason === undefined || poll.reason === exit
                  ? "Nothing started; it polls again at its next time"
                  : poll.reason,
            },
          }
        : {
            text: exit,
            state: "ok",
            bare: true,
            why: "The command listed its items",
          },
      // A failed poll's count is of the lines before the bad one: not what the source holds.
      items: failed
        ? { text: undefined, why: "The poll failed" }
        : { text: String(poll.items) },
      new: failed
        ? { text: undefined, why: "The poll failed" }
        : { text: String(poll.new) },
      started: { text: startedWords(poll), why: "No task started" },
    },
    ...(saysMore(poll) && { more: <More factory={factory} poll={poll} /> }),
  };
}

export function History(props: {
  readonly factory: string;
  readonly data: OneData;
  readonly more: (() => void) | undefined;
}) {
  const { factory, data, more } = props;
  const { automation, polls, total, now } = data;
  const [first] = automation.schedule;
  return (
    <Panel
      title="Poll history"
      action={`${polls.length} of ${pollsWords(total)} kept${first === undefined ? "" : ` · ${everyWords(first)}`}`}
      flush
    >
      <Rows
        label="Poll history"
        columns={POLLS}
        rows={polls.map((poll) => pollRow(factory, poll, now))}
        empty={
          automation.kind === "poll"
            ? "It has not polled yet"
            : "Nothing fires it, so it has no poll"
        }
      />
      {polls.length < total && (
        <Row apart>
          <span />
          {more === undefined ? (
            <Hint
              text={`The last ${MOST_POLLS} polls are shown`}
              detail="Your terminal has the rest: ofs triggers <automation> --limit N"
            />
          ) : (
            <Button look="ghost" size="small" onClick={more}>
              Show older polls
            </Button>
          )}
          <span />
        </Row>
      )}
    </Panel>
  );
}
