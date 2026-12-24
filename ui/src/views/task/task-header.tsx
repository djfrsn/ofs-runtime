/**
 * The task's header: where it belongs, its id with its ticket key beside it when it carries one,
 * its status (symbol, word and meaning), the full
 * request, why it failed and the command that retries it, and the facts: position, workspace,
 * repositories with their branches and commits, times, duration (with what it measures), tokens,
 * cost (with the turns that reported none named), rework, events and the evidence sheet.
 */
import { type ReactNode, useState } from "react";
import type {
  RepositoryView,
  TaskDeliveryView,
  TaskDetailView,
} from "../../../../src/ui/server/api-types.ts";
import {
  age,
  costText,
  duration,
  shortSha,
  stamp,
  tokens,
} from "../../format.ts";
import { StatusBadge } from "../../kit/badge.tsx";
import { Icon } from "../../kit/icons.tsx";
import { ViewTitle } from "../../kit/text.tsx";
import { type KeyValue, KeyValueList } from "../../kit/key-value.tsx";
import { RetryCommand } from "../shared/retry-command.tsx";
import { EvidenceSheet, type SheetState } from "./evidence.tsx";

/** What Duration measures, beside the number and in its tooltip. */
const DURATION_MEANING =
  "wall time from the task’s creation to its terminal event, waiting included";

/** A request longer than this is folded to six lines until the reader opens it. */
const LONG_REQUEST = 400;
const LONG_LINES = 6;

function Request(props: { readonly request: string }) {
  const [open, setOpen] = useState(false);
  const { request } = props;
  const long =
    request.length > LONG_REQUEST || request.split("\n").length > LONG_LINES;
  return (
    <>
      <p
        id="task-request"
        data-slot="task-request"
        className={
          long && !open
            ? "m-0 mt-sm mb-2xs max-w-245 line-clamp-6 text-md whitespace-pre-wrap break-words"
            : "m-0 mt-sm mb-2xs max-w-245 text-md whitespace-pre-wrap break-words"
        }
      >
        {request}
      </p>
      {long ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="task-request"
          onClick={() => setOpen(!open)}
          className="focus-ring cursor-pointer rounded-button frame-button border-transparent bg-transparent px-2xs text-sm text-ink-2 hover:bg-surface-alt"
        >
          {open ? "Show less" : "Show the whole request"}
        </button>
      ) : null}
    </>
  );
}

function Repository(props: { readonly repo: RepositoryView }) {
  const { repo } = props;
  return (
    <div data-slot="task-repository" className="break-all">
      <span className="font-mono font-semibold">{repo.repository}</span>{" "}
      <span className="font-mono">{repo.branch}</span>
      <span className="font-mono text-muted">
        {" "}
        base {shortSha(repo.baseCommit)} → head {shortSha(repo.headCommit)}
      </span>
      {repo.present ? null : (
        <span className="text-muted">
          {" "}
          (worktree removed; the branch is kept)
        </span>
      )}
    </div>
  );
}

/** The pull request the runtime delivered, as a link (docs/delivery.md). */
function PullRequest(props: { readonly delivery: TaskDeliveryView }) {
  const { delivery } = props;
  return (
    <span data-slot="task-pull-request" className="break-all">
      <a href={delivery.url} target="_blank" rel="noreferrer noopener">
        #{delivery.number}
      </a>{" "}
      <span className="font-mono">
        {delivery.head} → {delivery.base}
      </span>
      {delivery.draft ? <span className="text-muted"> · draft</span> : null}
    </span>
  );
}

function Missing(props: { readonly children: ReactNode }) {
  return (
    <span
      data-slot="cost-value"
      data-missing="true"
      className="italic text-muted"
    >
      {props.children}
    </span>
  );
}

function CostValue(props: { readonly task: TaskDetailView }) {
  const cost = costText(props.task.cost);
  return (
    <span data-slot="cost">
      {cost.missing ? (
        <Missing>{cost.main}</Missing>
      ) : (
        // An estimate is a figure, not a gap: it is shown as one, marked by its `~` and its note.
        <span
          data-slot="cost-value"
          data-estimated={cost.estimated ? "true" : undefined}
          className="font-semibold"
        >
          {cost.main}
        </span>
      )}
      {cost.note === null ? null : (
        <span data-slot="cost-note" className="text-muted">
          {" "}
          · {cost.note}
        </span>
      )}
    </span>
  );
}

function reworkText(task: TaskDetailView): string {
  if (task.rework <= 0) return "none";
  const stages = Object.entries(task.visits)
    .filter(([, visits]) => visits > 1)
    .map(([stage, visits]) => `${stage} ×${visits}`)
    .join(", ");
  return `sent back ${task.rework}× (visits: ${stages})`;
}

function facts(
  task: TaskDetailView,
  now: string,
  sheet: SheetState | null,
): KeyValue[] {
  const position = [
    task.position.scopes.join(" › "),
    task.position.phase,
    task.position.stage ?? "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
  const inStatus =
    task.statusSince === undefined
      ? "—"
      : `${age(task.statusSince, now)} since ${stamp(task.statusSince)}`;
  const counted =
    task.cost.inputTokens === null && task.cost.outputTokens === null;
  return [
    {
      term: "Position",
      value: <span className="font-mono">{position || "—"}</span>,
    },
    {
      term: "Workspace",
      value: <span className="font-mono break-all">{task.workspace}</span>,
    },
    {
      term: "Repositories",
      value:
        task.repositories.length > 0 ? (
          task.repositories.map((repo) => (
            <Repository key={`${repo.repository}:${repo.path}`} repo={repo} />
          ))
        ) : (
          <span className="text-muted">
            no git worktree (a plain folder, or not started)
          </span>
        ),
    },
    {
      term: "Pull request",
      value:
        task.delivery === undefined ? (
          <span className="text-muted">none delivered</span>
        ) : (
          <PullRequest delivery={task.delivery} />
        ),
    },
    {
      term: "Created",
      value: `${stamp(task.createdAt)} (${age(task.createdAt, now)} ago)`,
    },
    { term: "In status", value: inStatus },
    {
      term: "Duration",
      hint: DURATION_MEANING,
      value: (
        <span>
          {duration(task.durationMs)}
          <span className="text-sm text-muted"> · {DURATION_MEANING}</span>
        </span>
      ),
    },
    {
      term: "Tokens",
      value: counted ? (
        <Missing>not reported</Missing>
      ) : (
        `${tokens(task.cost.inputTokens)} in / ${tokens(task.cost.outputTokens)} out`
      ),
    },
    { term: "Cost", value: <CostValue task={task} /> },
    { term: "Rework", value: reworkText(task) },
    { term: "Events", value: String(task.eventCount) },
    {
      term: "Evidence sheet",
      value:
        sheet === null ? (
          <span className="text-muted">
            read from the log once it has loaded
          </span>
        ) : (
          <EvidenceSheet taskId={task.id} state={sheet} />
        ),
    },
  ];
}

export function TaskHeader(props: {
  readonly task: TaskDetailView;
  readonly now: string;
  readonly sheet: SheetState | null;
}) {
  const { task, now } = props;
  const stale = task.status === "running" && !task.runtimeAlive;
  return (
    <section aria-label={task.id} data-slot="task-head" className="mb-lg">
      <p data-slot="crumbs" className="m-0 mb-2xs text-sm text-muted">
        <a href="#/tasks">Tasks</a>
        {" / "}
        <a href={`#/tasks?factory=${encodeURIComponent(task.factory.id)}`}>
          {task.factory.name}
        </a>
      </p>
      <div
        data-slot="task-title-row"
        className="flex flex-wrap items-center gap-x-md gap-y-xs"
      >
        <ViewTitle verbatim>
          <span className="font-mono">{task.id}</span>
        </ViewTitle>
        {/* The ticket key beside the id: which slice of the plan this task is. `break-all`
            because a key of 64 letters has nothing to wrap at. */}
        {task.ticket === undefined ? null : (
          <span
            data-slot="task-ticket"
            className="font-mono text-md text-ink-2 break-all"
          >
            {task.ticket}
          </span>
        )}
        <StatusBadge
          status={task.status}
          meaning
          stale={stale}
          retryDueAt={task.retryDueAt}
        />
      </div>
      <Request request={task.request} />
      {task.failureReason === undefined ? null : (
        <p
          data-slot="task-failure"
          className="m-0 mt-xs flex items-start gap-xs text-ink-2"
        >
          <Icon name="error" />
          <span className="whitespace-pre-wrap break-words">
            <strong>Failed: </strong>
            {task.failureReason}
          </span>
        </p>
      )}
      {task.status === "failed" ? <RetryCommand taskId={task.id} /> : null}
      <div className="mt-md">
        <KeyValueList items={facts(task, now, props.sheet)} />
      </div>
    </section>
  );
}
