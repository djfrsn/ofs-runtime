/**
 * The Inbox of one factory: the gates that wait on a person, and the history of those that were
 * answered, with who answered each and how. A gate that waits is answered in its card
 * (`answer-row.tsx`), or on the page of its task, where each card leads. A released version that
 * waits stands over them, and leads to a place of its own (`version.tsx`). Nothing else here changes
 * anything.
 */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { AnswerList } from "../../kit/answer-list.tsx";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { ListBar, ListPage } from "../../kit/list-bar.tsx";
import { OpenGates } from "../../kit/open-gates.tsx";
import { PageHead } from "../../kit/page-head.tsx";
import { StateTabs } from "../../kit/state-tabs.tsx";
import { overviewQuery } from "../../data/reads.ts";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { RowAnswerForm } from "./answer-row.tsx";
import {
  type Filters,
  filtersSearch,
  NO_FILTERS,
  readFilters,
  TABS,
} from "./filters.ts";
import { NoAnswers, Narrowing } from "./narrowing.tsx";
import {
  type InboxData,
  inboxQuery,
  PAGE_SIZE,
  type VersionData,
} from "./reads.ts";
import { answeredRows, openRows, versionRows } from "./rows.ts";
import { useStill } from "./still.ts";
import { VersionPage } from "./version.tsx";
import { WaitingRows, waitsText } from "./waiting-rows.tsx";

/** The filters of the address, and the way to set one: the address is where they are kept. */
function useFilters(factory: string) {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const { search } = new URL(address, "http://control-room.invalid");
  const filters = useMemo(() => readFilters(search), [search]);
  const set = (change: Partial<Filters>) =>
    addresses.go(
      pageAddress(factory, "inbox") + filtersSearch({ ...filters, ...change }),
    );
  /** Which gate's form is shown: no step of the way back, since it leads nowhere else. */
  const show = (answer: string) =>
    addresses.replace(
      pageAddress(factory, "inbox") + filtersSearch({ ...filters, answer }),
    );
  return { filters, set, show };
}

const changesNote = (waiting: number) => {
  if (waiting === 0) return "";
  return waiting === 1
    ? "1 change is shown when you move away"
    : `${waiting.toLocaleString("en-US")} changes are shown when you move away`;
};

const footOf = (shown: number, total: number, factory: string) => {
  const of = factory === "" ? "" : ` of ${factory}`;
  const all = total.toLocaleString("en-US");
  return `Showing ${shown.toLocaleString("en-US")} of ${all} answered ${total === 1 ? "gate" : "gates"}${of}`;
};

/** The tabs with their counts, and beside them what narrows the history. */
function Head(props: {
  readonly first: InboxData | undefined;
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
  readonly note: string;
}) {
  const { first, filters, set, note } = props;
  // Counted as it is listed: the open gates the filters leave, and the versions.
  const waiting =
    first &&
    openRows(first.open, filters, first.now).length +
      versionRows(first.versions ?? [], filters).length;
  return (
    <ListBar
      note={note}
      end={<Narrowing first={first} filters={filters} set={set} />}
    >
      <StateTabs
        label="Gates"
        flush
        tabs={[
          {
            value: "open",
            label: "Open",
            count: waiting,
            waiting: true,
          },
          { value: "answered", label: "Answered", count: first?.answeredTotal },
        ]}
        value={filters.tab}
        onChange={(tab) =>
          set({
            tab: TABS.find((id) => id === tab) ?? NO_FILTERS.tab,
            answer: "",
          })
        }
      />
    </ListBar>
  );
}

/**
 * The tabs over the rows of one of them. While the reader is at either, no row comes or goes and
 * no count changes, so nothing moves away under them; the line of the tabs says that changes wait.
 */
function Held<Row extends { readonly id: string }>(props: {
  readonly rows: readonly Row[];
  /** What the reader asked for: a new one is shown at once. */
  readonly asked: string;
  readonly first: InboxData;
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
  readonly head: ReactNode;
  readonly children: (rows: readonly Row[]) => ReactNode;
}) {
  const { first, filters, set } = props;
  const { rows, waiting, held, hold } = useStill(props.rows, props.asked);
  // A count that gets a digit moves what stands after it: it waits with the rows.
  const [shown, setShown] = useState(first);
  if (!held && shown !== first) setShown(first);
  return (
    <ListPage
      head={props.head}
      tabs={
        <div {...hold}>
          <Head
            first={held ? shown : first}
            filters={filters}
            set={set}
            note={changesNote(waiting)}
          />
        </div>
      }
    >
      <div {...hold}>{props.children(rows)}</div>
    </ListPage>
  );
}

const NO_VERSIONS: readonly VersionData[] = [];

function Listing(props: {
  readonly pages: readonly InboxData[];
  readonly first: InboxData;
  readonly filters: Filters;
  /** What was asked for and has come: the address, and whether its answer is here. */
  readonly asked: string;
  readonly set: (change: Partial<Filters>) => void;
  /** Shows the form of one gate in its card, or with an empty id none. */
  readonly show: (gate: string) => void;
  readonly head: ReactNode;
  readonly more: ReactNode;
}) {
  const { pages, first, filters, set, show, head, more } = props;
  const { gate, started } = filters;
  const { versions = NO_VERSIONS } = first;
  const open = useMemo(
    () => [
      ...versionRows(versions, { gate, started }),
      ...openRows(first.open, { gate, started }, first.now),
    ],
    [versions, first.open, first.now, gate, started],
  );
  const all = first.open.length + versions.length;
  const answered = useMemo(() => answeredRows(pages), [pages]);
  const waiting = useMemo(
    () => new Map(first.open.map((one) => [one.id, one])),
    [first.open],
  );
  // The gates answered from here that the server still lists. A card that goes because its gate
  // was answered here is what the reader asked for: it is not held back while they are at it.
  const [sent, setSent] = useState<readonly string[]>([]);
  const leaving = sent.filter((id) => waiting.has(id)).length;
  // The form of a gate that no longer waits is no part of the address.
  const shown = waiting.get(filters.answer);
  const gone = filters.answer !== "" && shown === undefined;
  useEffect(() => {
    if (gone) show("");
  });
  // More of the rows is something the reader asked for, as another tab or filter is.
  const held = {
    asked: `${props.asked} ${pages.length} ${leaving}`,
    first,
    filters,
    set,
    head,
  };
  if (filters.tab === "open")
    return (
      <Held rows={open} {...held}>
        {(rows) =>
          open.length === 0 && all > 0 ? (
            <Empty
              what="No gate that waits matches the filters."
              next={waitsText(first.open.length, versions.length)}
              action={
                <Button onClick={() => set({ gate: "", started: "" })}>
                  Clear the filters
                </Button>
              }
            />
          ) : (
            <WaitingRows rows={rows} now={first.now}>
              {(gates) => (
                <OpenGates
                  label="What waits on you"
                  gates={gates}
                  now={first.now}
                  action="Review gate"
                  empty="Nothing waiting on you"
                  answering={{
                    open: shown?.id,
                    onOpen: (id) => show(id ?? ""),
                    form: shown && (
                      <RowAnswerForm
                        key={shown.id}
                        gate={shown}
                        onAnswered={(id) =>
                          setSent((before) => [...before, id])
                        }
                      />
                    ),
                  }}
                />
              )}
            </WaitingRows>
          )
        }
      </Held>
    );
  const factory = first.answered[0]?.factory.name ?? "";
  return (
    <Held rows={answered} {...held}>
      {(rows) =>
        first.answeredTotal === 0 ? (
          <NoAnswers filters={filters} set={set} />
        ) : (
          <AnswerList
            label="Answered gates"
            rows={rows}
            now={first.now}
            foot={footOf(rows.length, first.answeredTotal, factory)}
            more={more}
          />
        )
      }
    </Held>
  );
}

/** The line under the page's title. */
const ABOUT =
  "The gates the tasks of this factory stopped at: those that wait on you, and those that were answered, each with its answer and who gave it. Only an answer the log says a person gave is drawn as a person's. One from a delegate, a script or an agent says which of them it was.";

function Gates({ factory }: { readonly factory: string }) {
  const { ask } = useServices();
  const head = (
    <PageHead
      lead
      title="Inbox"
      about={ABOUT}
      action={
        <ButtonLink
          back
          to={{ kind: "inside", path: pageAddress(factory, "tasks") }}
          text="Tasks"
        />
      }
    />
  );
  const { filters, set, show } = useFilters(factory);
  const { gate, by, started, range } = filters;
  const asked = useMemo(
    () => ({ gate, by, started, range }),
    [gate, by, started, range],
  );
  // The frame believes an address until the server has named its factories; the gates of one it
  // does not name are not asked for, so an address that names nothing asks the server nothing.
  const { data: overview } = useQuery(overviewQuery(ask));
  const registered =
    overview !== undefined &&
    [...overview.factories, ...overview.problems].some(
      ({ id }) => id === factory,
    );
  const query = useInfiniteQuery({
    ...inboxQuery(ask, factory, asked),
    enabled: registered,
  });
  const { data, isError, dataUpdatedAt, hasNextPage, isFetchingNextPage } =
    query;
  const first = data?.pages[0];
  if (data === undefined || first === undefined) {
    if (isError)
      return (
        <ListPage head={head} tabs={null}>
          <Unavailable
            what="The server's answer about the gates cannot be read."
            next="The page and the server may be of two versions. Stop the control room and start it again."
            action={<Command command="ofs ui" />}
          />
        </ListPage>
      );
    return (
      <Content state={{ kind: "loading", label: "Loading the gates" }}>
        <ListPage
          head={head}
          tabs={<Head first={undefined} filters={filters} set={set} note="" />}
        >
          {null}
        </ListPage>
      </Content>
    );
  }
  const read = data.pages.reduce((sum, page) => sum + page.answered.length, 0);
  const left = first.answeredTotal - read;
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Listing
        pages={data.pages}
        first={first}
        filters={filters}
        // The list of another filter stays until its own has come, and that is shown at once.
        // Which form is shown asks for no other list.
        asked={`${filtersSearch({ ...filters, answer: "" })} ${query.isPlaceholderData}`}
        set={set}
        show={show}
        head={head}
        more={
          hasNextPage && (
            <Button
              size="row"
              loading={isFetchingNextPage}
              loadingLabel="Loading"
              onClick={() => void query.fetchNextPage()}
            >
              Show {Math.min(PAGE_SIZE, Math.max(left, 1))} more
            </Button>
          )
        }
      />
    </Content>
  );
}

/** Where the reader is: under the tasks of the factory. The page draws its own title. */
export const crumbs = ({ factory, rest }: PageProps): readonly Crumb[] => {
  const version = rest?.[0];
  const tasks = { label: "Tasks", to: pageAddress(factory, "tasks") };
  return version === undefined
    ? [tasks, { label: "Inbox" }]
    : [
        tasks,
        { label: "Inbox", to: pageAddress(factory, "inbox") },
        { label: version },
      ];
};

export function Page({ factory, rest }: PageProps) {
  const version = rest?.[0];
  return version === undefined ? (
    <Gates factory={factory} />
  ) : (
    <VersionPage factory={factory} named={version} />
  );
}
