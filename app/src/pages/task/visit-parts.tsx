/** The card of what one visit did: its checks, the requests it made, its commits, its turns, its review. */
import { RanOn } from "../../kit/agent-mark.tsx";
import { useState } from "react";
import { moneyText, tokensText } from "../../kit/format.ts";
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
} from "../../kit/visit-card.tsx";
import { Markdown } from "../../markdown.tsx";
import { pageAddress } from "../../shell/address.ts";
import type { VisitDepthData } from "./depth-reads.ts";
import { PAUSED } from "../../data/doing.ts";
import { clockText, shortCommit, usageText } from "./event-words.ts";
import { taskPlaceAddress } from "./place.ts";
import { useEventText } from "./visit-reads.ts";
import { durationText } from "./words.ts";
import { StageName } from "../../kit/stage-name.tsx";
import { stageName } from "../../kit/stage-words.ts";

type Check = VisitDepthData["checks"][number];
type Turn = VisitDepthData["turns"][number];

const sum = (values: readonly (number | undefined)[]) =>
  values.reduce<number>((all, one) => all + (one ?? 0), 0);

const times = (count: number) =>
  count === 1 ? "once" : count === 2 ? "twice" : `${count} times`;

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** A text of an event under its line, once it was asked for. */
function Text(props: {
  readonly task: string;
  readonly event: string;
  readonly path: string;
  readonly label: string;
  /** An agent wrote it or was sent it: it is Markdown. */
  readonly written?: boolean;
}) {
  const { text, note } = useEventText(
    props.task,
    props.event,
    props.path,
    true,
  );
  return (
    <LoadedText
      label={props.label}
      text={text}
      written={
        props.written && text !== undefined ? (
          <Markdown text={text} inCard />
        ) : undefined
      }
      note={note}
    />
  );
}

/** In words, how a check went over all the times it was tried. */
function checkWords(check: Check): string {
  const failed = check.runs.filter(({ passed }) => !passed).length;
  if (!check.passed) return "Failed";
  return failed === 0 ? "Passed" : `Passed after failing ${times(failed)}`;
}

function Run(props: {
  readonly task: string;
  readonly check: Check;
  readonly run: Check["runs"][number];
}) {
  const { run, check } = props;
  const [shown, setShown] = useState(false);
  const label = `attempt ${run.attempt}`;
  return (
    <CheckRun
      label={label}
      passed={run.passed}
      words={
        run.passed
          ? "passed"
          : run.timedOut
            ? "timed out"
            : run.exitCode === null
              ? "failed"
              : `failed · exit ${run.exitCode}`
      }
      detail={
        run.durationMs === undefined ? undefined : durationText(run.durationMs)
      }
      action={
        <ShowText
          text={shown ? "Hide output" : "Show output"}
          of={`${check.name}, ${label}`}
          shown={shown}
          onClick={() => setShown(!shown)}
        />
      }
    >
      {shown && (
        <Text
          task={props.task}
          event={run.event}
          path="payload.output"
          label={`Output of ${check.name}, ${label}`}
        />
      )}
    </CheckRun>
  );
}

function Checks({ task, depth }: Props) {
  const { checks } = depth;
  const runs = sum(checks.map((check) => check.runs.length));
  const failed = sum(
    checks.map((check) => check.runs.filter((run) => !run.passed).length),
  );
  const failing = checks
    .filter(({ passed }) => !passed)
    .map(({ name }) => name);
  return (
    <VisitFold
      title="Checks"
      count={runs}
      beside={
        runs === 0
          ? undefined
          : failing.length > 0
            ? `${failing.join(", ")} failed`
            : failed === 0
              ? "passed"
              : `passed · ${failed.toLocaleString("en-US")} failed before`
      }
    >
      {checks.length === 0 && <VisitNote text="This visit had no checks." />}
      {checks.map((check) => (
        <CheckLine
          key={check.name}
          passed={check.passed}
          command={check.command === "" ? check.name : check.command}
          words={checkWords(check)}
          beside={[
            `tried ${times(check.runs.length)}`,
            durationText(sum(check.runs.map((run) => run.durationMs))),
          ].join(" · ")}
        >
          {/* One try that passed says nothing more than its check does. */}
          {(check.runs.length > 1 || !check.passed) &&
            check.runs.map((run) => (
              <Run key={run.event} task={task} check={check} run={run} />
            ))}
        </CheckLine>
      ))}
    </VisitFold>
  );
}

const whatOf = (one: VisitDepthData["permissions"][number]) =>
  [one.tool === "" ? one.toolKind : one.tool, one.command]
    .filter((part) => part !== undefined && part !== "")
    .join(": ");

function Permissions({ factory, depth }: Props) {
  const { allowed, denied, permissions } = depth;
  const shownAllowed = permissions.filter(
    ({ decision }) => decision === "allowed",
  );
  return (
    <VisitFold
      title="Permissions"
      count={allowed + denied}
      beside={
        denied > 0
          ? `${denied.toLocaleString("en-US")} denied`
          : allowed > 0
            ? "all allowed"
            : undefined
      }
    >
      {permissions
        .filter(({ decision }) => decision === "denied")
        .map((one) => (
          <DeniedCard
            key={one.event}
            what={whatOf(one)}
            command={one.command}
            at={clockText(one.at)}
            note={one.reason}
          />
        ))}
      {allowed + denied === 0 && (
        <VisitNote text="No request for a permission was decided in this visit." />
      )}
      {allowed > 0 && (
        <MiniFold title={plural(allowed, "allowed request")}>
          {shownAllowed.map((one) => (
            <AllowedLine
              key={one.event}
              what={whatOf(one)}
              command={one.command}
              at={clockText(one.at)}
            />
          ))}
          {allowed > shownAllowed.length && (
            <span>
              {shownAllowed.length === 0
                ? "They are listed in the activity, under Tool calls."
                : `${(allowed - shownAllowed.length).toLocaleString("en-US")} more are listed in the activity, under Tool calls.`}
            </span>
          )}
        </MiniFold>
      )}
      <CardLink
        text="Permission rules for this factory"
        to={pageAddress(factory, "blueprint")}
      />
    </VisitFold>
  );
}

function Commits({ depth }: Props) {
  const { commits } = depth;
  return (
    <VisitFold title="Commits" count={commits.length} close>
      {commits.length === 0 && (
        <VisitNote text="This visit committed nothing." />
      )}
      {commits.map((one) => (
        <CommitLine
          key={one.event}
          commit={shortCommit(one.commit)}
          text={`${one.repository} · ${one.paths.join(", ")}`}
          beside={plural(one.pathCount, "file")}
        />
      ))}
      {commits.length > 0 && (
        <VisitNote text="Not built yet: how many lines each commit added and took away." />
      )}
    </VisitFold>
  );
}

const TURN_KIND = new Map([
  ["stage", "The stage's work"],
  ["edge", "Picks an edge"],
  ["gate", "Decides a gate"],
  ["judge", "Judges the work"],
]);

/** What a turn took: its tool calls, its tokens in and out, its cost and its time. */
const turnTook = (turn: Turn) =>
  [
    turn.toolCalls === undefined
      ? undefined
      : plural(turn.toolCalls, "tool call"),
    turn.inputTokens === undefined && turn.outputTokens === undefined
      ? undefined
      : `${tokensText(turn.inputTokens ?? 0)} / ${tokensText(turn.outputTokens ?? 0)}`,
    turn.usd === undefined ? undefined : moneyText(turn.usd),
    turn.durationMs === undefined ? undefined : durationText(turn.durationMs),
  ]
    .filter((part) => part !== undefined)
    .join(" · ");

function OneTurn(props: {
  readonly task: string;
  readonly turn: Turn;
  readonly at: number;
  /** Its reply is shown from the start. */
  readonly open: boolean;
  /** What is said of it while it has no end. */
  readonly going: string;
}) {
  const { turn, at } = props;
  const [shown, setShown] = useState<"prompt" | "reply" | undefined>(
    props.open ? "reply" : undefined,
  );
  const label = `turn ${at}`;
  const show = (what: "prompt" | "reply") => (
    <ShowText
      text={`${shown === what ? "Hide" : "Show"} ${what}`}
      of={label}
      shown={shown === what}
      onClick={() => setShown(shown === what ? undefined : what)}
    />
  );
  return (
    <TurnLine
      label={label}
      text={[
        TURN_KIND.get(turn.kind) ?? turn.kind,
        `attempt ${turn.attempt}`,
        turn.endedAt === undefined ? props.going : undefined,
      ]
        .filter((part) => part !== undefined)
        .join(" · ")}
      beside={turnTook(turn)}
      actions={
        turn.event === undefined ? undefined : (
          <>
            {show("prompt")}
            {show("reply")}
          </>
        )
      }
    >
      {shown !== undefined && turn.event !== undefined && (
        <Text
          key={shown}
          task={props.task}
          event={turn.event}
          path={`payload.${shown}`}
          label={`The ${shown} of ${label}`}
          written
        />
      )}
    </TurnLine>
  );
}

function Turns({ task, depth, paused }: Props) {
  const { turns } = depth;
  const going = paused ? PAUSED.word.toLowerCase() : "still going";
  // What the visit came to is in the last reply; one still being written has no text yet.
  const last = turns.findLast((turn) => turn.event !== undefined);
  const running = turns.some((turn) => turn.endedAt === undefined);
  const cost = turns.some((turn) => turn.usd !== undefined)
    ? moneyText(sum(turns.map((turn) => turn.usd)))
    : undefined;
  const usage = turns.some((turn) => turn.inputTokens !== undefined)
    ? usageText(
        sum(turns.map((turn) => turn.inputTokens)),
        sum(turns.map((turn) => turn.outputTokens)),
      )
    : undefined;
  return (
    <VisitFold
      title="Turns"
      count={turns.length}
      beside={
        [usage, cost, running ? `1 ${going}` : undefined]
          .filter(Boolean)
          .join(" · ") || undefined
      }
      close
    >
      {turns.length === 0 && <VisitNote text="No agent turn was asked for." />}
      {turns.map((turn, at) => (
        <OneTurn
          key={turn.event ?? `${turn.kind}/${turn.attempt}/${at}`}
          task={task}
          turn={turn}
          at={at + 1}
          open={turn === last}
          going={going}
        />
      ))}
    </VisitFold>
  );
}

function Reviewed({ factory, task, depth }: Props) {
  const by = depth.reviewedBy;
  if (by === undefined) return null;
  const why = [
    by.tier === undefined ? undefined : `Risk tier: ${by.tier}.`,
    ...by.tierReasons,
    by.role === undefined ? undefined : `Reviewer's role: ${by.role}.`,
    by.independence === undefined
      ? undefined
      : `Independence from the author: ${by.independence}.`,
  ].filter((line) => line !== undefined);
  return (
    <ReviewedLine
      why={
        why.length === 0 ? undefined : (
          <MiniFold title="Why this reviewer">
            {why.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </MiniFold>
        )
      }
      link={
        <CardLink
          end
          text="Open review"
          to={taskPlaceAddress(factory, task, { stage: by.n })}
        />
      }
    >
      {by.skipped === undefined ? "Reviewed at " : "Review skipped at "}
      <StageName id={by.stage} />
      {by.skipped !== undefined && `: ${by.skipped}`}
      {by.skipped === undefined && by.adapter !== undefined && (
        <>
          {" by "}
          {by.model === undefined ? (
            <code>{by.adapter}</code>
          ) : (
            <RanOn adapter={by.adapter} model={by.model} />
          )}
        </>
      )}
    </ReviewedLine>
  );
}

interface Props {
  readonly factory: string;
  readonly task: string;
  readonly depth: VisitDepthData;
  /** Its runner is stopped: a turn without an end does not go on. */
  readonly paused: boolean;
}

export const VisitDid = (props: Props) => (
  <VisitCard
    label={`What visit ${props.depth.visit} of ${stageName(props.depth.stage)} did`}
  >
    <Checks {...props} />
    <Permissions {...props} />
    <Commits {...props} />
    <Turns {...props} />
    <Reviewed {...props} />
  </VisitCard>
);
