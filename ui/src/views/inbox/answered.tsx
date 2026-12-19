/**
 * The answered gates of every factory, most recently answered first, twenty at a time: "Show
 * more answered gates" loads the next page. Each shows the gate, the task, the answer, the exact
 * words, and who gave it: an answer from a script, a test, CI or a bot, or one recorded as
 * non-interactive, is labelled "not a person", never as one.
 *
 * Each further page is its own resource, so it follows the event feed as the first page does,
 * and a reload keeps every page the reader opened.
 */
import { useCallback, useEffect, useState } from "react";
import type {
  AnsweredGateView,
  InboxResponse,
} from "../../../../src/ui/web/api-types.ts";
import { age, plural } from "../../format.ts";
import { Badge, CountBadge } from "../../kit/badge.tsx";
import { Button } from "../../kit/button.tsx";
import { type Resource, useResource } from "../../data/services.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { inboxSchema } from "./schema.ts";
import { actor } from "./words.ts";

/** Answered gates per page, as the current page asks for them. */
const ANSWERED_PAGE = 20;

export function inboxPath(offset: number): string {
  const first = `/api/inbox?answered=${ANSWERED_PAGE}`;
  return offset === 0 ? first : `${first}&offset=${offset}`;
}

function Who(props: { readonly gate: AnsweredGateView }) {
  const who = actor(props.gate);
  return (
    <p
      data-slot="who"
      data-person={who.person ? "true" : "false"}
      className="m-0 mt-xs flex flex-wrap items-center gap-xs text-sm text-muted"
    >
      <Badge
        tone={who.person ? "outline" : "neutral"}
        icon={who.person ? "person" : "code"}
      >
        {who.person ? "person" : "not a person"}
      </Badge>
      {who.text}
    </p>
  );
}

function AnsweredRow(props: {
  readonly gate: AnsweredGateView;
  readonly now: string;
}) {
  const { gate } = props;
  const words = gate.text !== undefined && gate.text !== "";
  return (
    <li
      data-slot="answered-gate"
      className="frame-t border-line px-md py-sm first:border-t-0"
    >
      <div className="flex flex-wrap items-center gap-xs text-sm text-ink-2">
        <span className="font-mono">{gate.gate}</span>
        <span aria-hidden="true" className="text-faint">
          ·
        </span>
        <span>{gate.factory.name}</span>
        <span aria-hidden="true" className="text-faint">
          ·
        </span>
        <a
          href={`#/task/${encodeURIComponent(gate.taskId)}`}
          className="font-mono"
        >
          {gate.taskId}
        </a>
        <span className="min-w-0 flex-[1_1_10rem] truncate text-muted">
          {gate.taskTitle}
        </span>
        <span className="whitespace-nowrap text-muted">
          {gate.answeredAt === undefined
            ? "when it was answered is not recorded"
            : `${age(gate.answeredAt, props.now)} ago`}
        </span>
      </div>
      <p className="m-0 mt-3xs font-semibold break-words">
        {gate.question.split("\n")[0] ?? ""}
      </p>
      {gate.choice === undefined ? null : (
        <p className="m-0 mt-xs flex items-center gap-xs">
          Answer
          <Badge tone="outline" mono>
            {gate.choice}
          </Badge>
        </p>
      )}
      {words ? (
        <blockquote
          data-slot="answer-words"
          className="m-0 mt-xs rule-l border-l-line-strong pl-sm whitespace-pre-wrap break-words"
        >
          {gate.text}
        </blockquote>
      ) : null}
      {gate.choice === undefined && !words ? (
        <p className="m-0 mt-xs text-muted">(no words)</p>
      ) : null}
      <Who gate={gate} />
    </li>
  );
}

/** Loads one further page and reports it; it draws nothing itself. */
function PageLoader(props: {
  readonly offset: number;
  readonly onPage: (offset: number, page: Resource<InboxResponse>) => void;
}) {
  const page = useResource(inboxPath(props.offset), inboxSchema);
  const { offset, onPage } = props;
  useEffect(() => onPage(offset, page), [offset, onPage, page]);
  return null;
}

/** The rows of the first page and every page loaded after it, each gate once. */
function combine(
  first: InboxResponse,
  offsets: readonly number[],
  pages: ReadonlyMap<number, Resource<InboxResponse>>,
) {
  const rows = new Map<string, AnsweredGateView>();
  for (const gate of first.answered) rows.set(gate.id, gate);
  let next = first.answeredNext;
  let loading = false;
  let error: string | null = null;
  for (const offset of offsets) {
    const page = pages.get(offset);
    if (page === undefined || page.kind === "loading") {
      loading = true;
      continue;
    }
    if (page.kind === "failed") {
      error = page.message;
      continue;
    }
    for (const gate of page.data.answered) rows.set(gate.id, gate);
    next = page.data.answeredNext;
  }
  return { rows: [...rows.values()], next, loading, error };
}

export function AnsweredGates(props: { readonly data: InboxResponse }) {
  const { data } = props;
  const [offsets, setOffsets] = useState<readonly number[]>([]);
  // A press after a page failed to load asks for it again: its loader starts anew.
  const [attempt, setAttempt] = useState(0);
  const [pages, setPages] = useState<
    ReadonlyMap<number, Resource<InboxResponse>>
  >(new Map());
  const onPage = useCallback(
    (offset: number, page: Resource<InboxResponse>) =>
      setPages((now) => new Map(now).set(offset, page)),
    [],
  );
  const { rows, next, loading, error } = combine(data, offsets, pages);
  return (
    <section aria-labelledby="inbox-answered-title" data-slot="answered">
      <SectionTitle id="inbox-answered-title">
        Answered gates
        <CountBadge count={data.answeredTotal} what="answered gates" />
      </SectionTitle>
      {offsets.map((offset) => (
        <PageLoader
          key={`${offset}:${attempt}`}
          offset={offset}
          onPage={onPage}
        />
      ))}
      {data.answeredTotal === 0 ? (
        <p className="m-0 text-muted">
          No gate of any factory has been answered yet.
        </p>
      ) : (
        <>
          <ul
            aria-labelledby="inbox-answered-title"
            data-slot="answered-list"
            className="m-0 list-none rounded-card frame border-line bg-surface p-0"
          >
            {rows.map((gate) => (
              <AnsweredRow key={gate.id} gate={gate} now={data.now} />
            ))}
          </ul>
          <p data-slot="list-foot" className="m-0 mt-xs text-sm text-muted">
            {error !== null
              ? `Could not load more: ${error}`
              : `Showing ${rows.length} of ${plural(data.answeredTotal, "answered gate")}.`}
          </p>
          {next === undefined ? null : (
            <Button
              variant="quiet"
              disabled={loading}
              onPress={() => {
                if (offsets.includes(next)) setAttempt((n) => n + 1);
                else setOffsets([...offsets, next]);
              }}
            >
              Show more answered gates
            </Button>
          )}
        </>
      )}
    </section>
  );
}
