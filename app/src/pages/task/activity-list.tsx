/**
 * The rows of an activity: how it began, what is newest, and between them the middle, hidden until
 * a person opens it. The newest rows come by themselves while the end of the list is looked at. A
 * person who reads further up, or has a row open, keeps the rows as they are: a button says how
 * many are new and goes to them. Rows that are already listed go on being brought up to date.
 */
import { useQuery } from "@tanstack/react-query";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityRows } from "../../kit/activity.tsx";
import {
  HiddenMiddle,
  type Held,
  LatestButton,
  ListEnd,
  MiddleEnd,
} from "../../kit/activity-live.tsx";
import { useServices } from "../../shell/services.ts";
import {
  type ActivityData,
  type ActivityOf,
  activityQuery,
  type UnitData,
} from "./activity-reads.ts";
import { isNamed, type Named, RowsOf, unitKey } from "./activity-row-parts.tsx";
import { UnitRow } from "./activity-rows.tsx";
import type { EventKind } from "./depth-reads.ts";
import { plural } from "./event-parts.ts";
import type { TaskData } from "./reads.ts";

type Middle = NonNullable<ActivityData["middle"]>;

/** Whether the end of the list is in view; yes where the browser cannot say. */
function useInView(ref: RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (ref.current === null || !("IntersectionObserver" in window)) return;
    const seen = new IntersectionObserver((entries) =>
      setInView(entries.at(-1)?.isIntersecting === true),
    );
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, [ref]);
  return inView;
}

/** What a person has open in the rows; `reading` while there is anything. */
function useOpened(reading: boolean) {
  const [state, setState] = useState({ open: new Set<string>(), reading });
  const onOpen = useCallback(
    (key: string, on: boolean) =>
      setState((was) => {
        const open = new Set(was.open);
        if (on) open.add(key);
        else open.delete(key);
        return { open, reading: on || (was.reading && open.size > 0) };
      }),
    [],
  );
  const onRead = useCallback(
    () => setState((was) => ({ ...was, reading: false })),
    [],
  );
  return { ...state, onOpen, onRead };
}

/** The part of the page that scrolls and has the element in it. */
function scrollerOf(element: HTMLElement): Element | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return document.scrollingElement;
}

/**
 * Opens and closes the middle so that what a person looks at stays where it is on the screen: the
 * rows over it, or, when it is closed from its bottom, the rows under it.
 */
function useMiddle(ready: boolean, openFirst: boolean) {
  const [want, setWant] = useState(openFirst);
  const [drawn, setDrawn] = useState(false);
  /** Once it was opened its rows stay read, so that it opens again at once. */
  const [asked, setAsked] = useState(openFirst);
  const block = useRef<HTMLButtonElement>(null);
  const top = useRef<HTMLButtonElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const kept = useRef<{ from: "top" | "bottom"; at: number }>(undefined);

  // Its rows are drawn when they are there: until then the block says that they are being read.
  useLayoutEffect(() => {
    if (!want || !ready || drawn) return;
    const at = block.current?.getBoundingClientRect().top;
    if (at !== undefined) kept.current = { from: "top", at };
    setDrawn(true);
  }, [want, ready, drawn]);

  useLayoutEffect(() => {
    const was = kept.current;
    kept.current = undefined;
    if (was === undefined) return;
    const strip = drawn ? top.current : block.current;
    const still = was.from === "bottom" ? end.current : strip;
    if (still !== null) {
      const moved = still.getBoundingClientRect().top - was.at;
      scrollerOf(still)?.scrollBy({ top: moved, behavior: "instant" });
    }
    strip?.focus({ preventScroll: true });
  }, [drawn]);

  return {
    refs: { block, top, end },
    asked,
    drawn: drawn && ready,
    busy: want && !ready,
    open: () => {
      setWant(true);
      setAsked(true);
    },
    close: (from: "top" | "bottom") => {
      const still = from === "bottom" ? end.current : top.current;
      if (still !== null)
        kept.current = { from, at: still.getBoundingClientRect().top };
      setWant(false);
      setDrawn(false);
    },
  };
}

const some = (count: number, text: string, fail = false): Held[] =>
  count === 0 ? [] : [{ text, fail }];

function holdsOf(middle: Middle): Held[] {
  const { calls, turns, commits, failedChecks, deniedCalls } = middle;
  return [
    ...some(calls, plural(calls, "tool call")),
    ...some(turns, plural(turns, "turn")),
    ...some(commits, plural(commits, "commit")),
    ...some(failedChecks, plural(failedChecks, "failed check"), true),
    ...some(deniedCalls, `${deniedCalls.toLocaleString("en-US")} denied`, true),
  ];
}

/** The rows of an answer that are shown while the middle is hidden. */
const outerUnits = ({ start, current, end }: ActivityData): UnitData[] => [
  ...start,
  ...(current === undefined ? [] : [{ turn: current }]),
  ...end,
];

/** The rows as the newest answer has them; one it does not have any more stays as it was. */
function useUpdated(newest: ActivityData): (unit: UnitData) => UnitData {
  return useMemo(() => {
    const units = outerUnits(newest);
    const fresh = new Map(units.map((unit) => [unitKey(unit), unit]));
    return (unit) =>
      "calls" in unit ? unit : (fresh.get(unitKey(unit)) ?? unit);
  }, [newest]);
}

/** The newest call, while it is under way. */
function nowOf(newest: ActivityData): string | undefined {
  if (!newest.live) return undefined;
  const last = outerUnits(newest).findLast((unit) => "call" in unit);
  return last === undefined || last.call.endedAt !== undefined
    ? undefined
    : unitKey(last);
}

const Units = ({ units }: { readonly units: readonly UnitData[] }) =>
  units.map((unit) => <UnitRow key={unitKey(unit)} unit={unit} />);

/** The middle, hidden with the turn that goes on after it, or its rows between the two strips. */
function Between(props: {
  readonly shown: ActivityData;
  readonly middle: ReturnType<typeof useMiddle>;
  readonly updated: (unit: UnitData) => UnitData;
}) {
  const { shown, middle, updated } = props;
  const { block, top } = middle.refs;
  if (shown.middle === undefined) return null;
  const { count, units = [] } = shown.middle;
  if (middle.drawn)
    return (
      <>
        <MiddleEnd ref={top} end="top" onClose={() => middle.close("top")} />
        <Units units={units.map(updated)} />
        <MiddleEnd end="bottom" onClose={() => middle.close("bottom")} />
      </>
    );
  return (
    <>
      <HiddenMiddle
        ref={block}
        text={`Load ${count.toLocaleString("en-US")} more`}
        holds={holdsOf(shown.middle)}
        busy={middle.busy}
        onOpen={middle.open}
      />
      {shown.current !== undefined && (
        <UnitRow unit={updated({ turn: shown.current })} />
      )}
    </>
  );
}

/** The row the address names is behind the middle. */
const isHidden = (brief: ActivityData, named: Named | undefined) =>
  named !== undefined &&
  brief.middle !== undefined &&
  !outerUnits(brief).some((unit) => isNamed(unit, named));

/** Brings the named row into view once, after it is drawn; nothing else moves by itself. */
function useNamedRow() {
  const scrolled = useRef(false);
  return useCallback((row: HTMLLIElement | null) => {
    if (row === null || scrolled.current) return;
    scrolled.current = true;
    row.scrollIntoView({ block: "center" });
  }, []);
}

interface ListProps {
  readonly factory: string;
  readonly task: TaskData;
  readonly of: ActivityOf;
  readonly kinds: readonly EventKind[];
  /** The answer without the middle. */
  readonly brief: ActivityData;
  readonly named: Named | undefined;
  /** The server's time when the task was last read. */
  readonly now: string;
}

/** The answer that is shown, and the newest there is. */
function useAnswers(props: ListProps) {
  const { factory, task, of, kinds, brief, named } = props;
  const { ask } = useServices();
  const [openFirst] = useState(() => isHidden(brief, named));
  const [shown, setShown] = useState(brief);
  const middle = useMiddle(shown.middle?.units !== undefined, openFirst);
  const whole = useQuery({
    ...activityQuery(ask, { factory, task: task.id }, { of, kinds }, true),
    enabled: middle.asked,
  }).data?.activity;
  const newest = whole ?? brief;
  const opened = useOpened(named !== undefined);
  const follow = useInView(middle.refs.end) && !opened.reading;
  // An answer is taken over while a person is at its end, and when it brings what they asked for.
  const brings = middle.busy && newest.middle?.units !== undefined;
  if (shown !== newest && (follow || brings)) setShown(newest);
  return { shown, setShown, newest, middle, opened, follow };
}

export function ActivityList(props: ListProps) {
  const { factory, task, of, named, now: clock } = props;
  const { shown, setShown, newest, middle, opened, follow } = useAnswers(props);
  const { open, onOpen, onRead } = opened;
  const { end } = middle.refs;
  const onNamed = useNamedRow();
  const [jumps, setJumps] = useState(0);
  useEffect(() => {
    if (jumps > 0) end.current?.scrollIntoView({ block: "nearest" });
  }, [jumps, end]);
  const updated = useUpdated(newest);
  const now = nowOf(newest);
  const rows = useMemo(
    () => ({ factory, task, of, named, onNamed, clock, now, open, onOpen }),
    [factory, task, of, named, onNamed, clock, now, open, onOpen],
  );
  const fresh = Math.max(0, newest.total - shown.total);
  return (
    <RowsOf value={rows}>
      <ActivityRows label="The events, oldest first">
        <Units units={shown.start.map(updated)} />
        <Between shown={shown} middle={middle} updated={updated} />
        <Units units={shown.end.map(updated)} />
      </ActivityRows>
      <ListEnd ref={end} />
      {!follow && fresh > 0 && (
        <LatestButton
          text={`Latest · ${fresh.toLocaleString("en-US")} new`}
          onClick={() => {
            onRead();
            setShown(newest);
            setJumps(jumps + 1);
          }}
        />
      )}
    </RowsOf>
  );
}
