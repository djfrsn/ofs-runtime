/**
 * The runs of one automation, newest first: its polls, or the starts of its one task. Of a poll, when each ran, what its command came to, how many
 * items it saw and which tasks it started. A row that has more to say opens in place: why it
 * failed and the end of its command's output, whole and as plain text, and each item it started,
 * refused, held or found claimed.
 */
import { OutsideText } from "../../kit/automation-card.tsx";
import {
  DetailCard,
  type PollRow,
  PollTable,
} from "../../kit/automation-detail.tsx";
import { Button } from "../../kit/button.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { RowFact, RowFacts } from "../../kit/rows.tsx";
import { titledOf, titleLine } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import { MOST_POLLS, type OneData, type PollData } from "./reads.ts";
import {
  askerWords,
  clockWords,
  everyWords,
  pollsWords,
  startsWords,
  tasksWords,
} from "./words.ts";

/** What a poll says besides its numbers; undefined for one that says nothing more. */
function More(props: { readonly factory: string; readonly poll: PollData }) {
  const { factory, poll } = props;
  const { started, refused, held, skipped, claims, asked } = poll;
  return (
    <Stack gap="small">
      {poll.reason !== undefined && (
        <OutsideText label="Why it failed" text={poll.reason} />
      )}
      {poll.output !== undefined && poll.output !== "" && (
        <OutsideText
          label="The end of the command's output"
          text={poll.output}
        />
      )}
      {asked !== undefined && (
        <RowFacts>
          <RowFact label="Asked for by" value={askerWords(asked)} />
        </RowFacts>
      )}
      {started.map(({ key, taskId, status, ...called }) => (
        <RowFacts key={taskId}>
          <RowFact label="Started for" value={key} mono />
          <Link
            small
            text={titleLine(titledOf({ ...called, id: taskId }))}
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
  poll.output !== undefined ||
  poll.asked !== undefined ||
  poll.started.length + poll.refused.length > 0 ||
  poll.held.length + poll.skipped.length > 0 ||
  poll.claims !== undefined;

function startedWords(poll: PollData): string | undefined {
  const { started } = poll;
  const [first] = started;
  if (first === undefined) return undefined;
  if (poll.ran === "task") return titledOf({ ...first, id: first.taskId }).text;
  const keys =
    started.length > 2
      ? `${first.key} and ${started.length - 1} more`
      : started.map(({ key }) => key).join(", ");
  return `${tasksWords(started.length)} · ${keys}`;
}

/** What a failed run is followed by, where the runner fires the automation by itself. */
const againWords = (poll: PollData, fires: boolean) =>
  `Nothing started${fires ? `; it ${poll.ran === "task" ? "starts" : "polls"} again at its next time` : ""}`;

/** `exit 0`, or for the start of a task whether there was one. */
function endWords(poll: PollData): string {
  if (poll.ran === "task")
    return poll.result === "failed" ? "failed" : "started";
  return poll.exitCode === null ? "no exit" : `exit ${poll.exitCode}`;
}

function pollRow(
  factory: string,
  poll: PollData,
  now: string,
  fires: boolean,
): PollRow {
  const failed = poll.result === "failed";
  const exit = endWords(poll);
  const words = startedWords(poll);
  const [first] = poll.started;
  // A failed poll's reason stands after its exit unless it only says the exit again.
  const reason =
    poll.reason === undefined || poll.reason === exit ? undefined : poll.reason;
  return {
    id: poll.at,
    time: clockWords(poll.at, now),
    exit,
    failed,
    ...(!failed &&
      poll.asked !== undefined && {
        after: `asked for by ${askerWords(poll.asked)}`,
      }),
    ...(failed && reason !== undefined && { after: reason }),
    ...(failed && { under: againWords(poll, fires) }),
    // A failed poll's count is of the lines before the bad one: not what the source holds.
    items: failed ? undefined : poll.items,
    fresh: failed ? undefined : poll.new,
    ...(words !== undefined &&
      first !== undefined && {
        started:
          poll.started.length === 1
            ? {
                text: words,
                to: taskAddress(factory, first.taskId),
                ...(poll.ran === "task" && {
                  of: titledOf({ ...first, id: first.taskId }),
                }),
              }
            : { text: words },
      }),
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
  const all = polls.length >= total;
  const poll = automation.kind === "poll";
  const title = poll ? "Poll history" : "Start history";
  const many = poll ? pollsWords : startsWords;
  const word = poll ? "poll" : "start";
  // The design's foot stands under every history; with no older poll it is there and off.
  const older =
    more === undefined || all ? (
      <Button
        look="ghost"
        size="small"
        aria-disabled
        title={
          all
            ? `Every ${word} that is kept is shown`
            : `The last ${MOST_POLLS} ${word}s are shown; your terminal has the rest: ofs triggers <automation> --limit N`
        }
      >
        Show older {word}s
      </Button>
    ) : (
      <Button look="ghost" size="small" onClick={more}>
        Show older {word}s
      </Button>
    );
  return (
    <DetailCard
      title={title}
      tight
      end={`${polls.length} of ${many(total)} kept${first === undefined ? "" : ` · ${everyWords(first)}`}`}
    >
      <PollTable
        label={title}
        starts={!poll}
        rows={polls.map((one) => pollRow(factory, one, now, automation.fires))}
        empty={poll ? "It has not polled yet" : "It has not started a task yet"}
        foot={older}
      />
    </DetailCard>
  );
}
