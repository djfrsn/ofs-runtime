/**
 * The worker of a visit in the timeline: its line opens its conversation right under it, with the
 * entries the stage's own page has (`visit-talk.tsx`). The address says which are open.
 */
import { type RefObject, useEffect, useRef } from "react";
import { StageAgain, type StageEnd } from "../../kit/stage-list.tsx";
import { StageName } from "../../kit/stage-name.tsx";
import { stageName, workerName } from "../../kit/stage-words.ts";
import { WorkerQuiet, WorkerTalk } from "../../kit/worker-talk.tsx";
import { plural } from "./event-parts.ts";
import { partsOfTalk, talkOf, useTalks } from "./place.ts";
import type { TaskData, VisitData } from "./reads.ts";
import { WINDOW } from "./talk-reads.ts";
import { isAtWork, severalIn, turnsOf } from "./visit-kind.ts";
import { Entries } from "./visit-talk.tsx";
import { useWorkerLooks } from "./worker-looks.ts";

/** What a reader does that says they look elsewhere now. */
const MOVES = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/**
 * Brings what a press opened in sight, and keeps it there while it is read and gets higher, until
 * the reader does something; and the line again once it is closed. Gives what to call at the press.
 */
function useInSight(
  row: RefObject<HTMLElement | null>,
  open: boolean,
  /** It begins at its end. */
  live: boolean,
) {
  const pressed = useRef(false);
  useEffect(() => {
    const drawn = row.current;
    if (!pressed.current || drawn === null) return;
    pressed.current = false;
    // Closed, its line has the focus: it is seen, though it was scrolled past.
    if (!open) {
      drawn.scrollIntoView({ block: "nearest" });
      return;
    }
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(() => {
      const room = drawn.closest(WINDOW)?.clientHeight ?? window.innerHeight;
      const fits = drawn.offsetHeight <= room;
      // Of one that is higher than the timeline, what is read first is in sight.
      drawn.scrollIntoView({
        block: fits ? "nearest" : live ? "end" : "start",
      });
    });
    sizes.observe(drawn);
    const stop = () => sizes.disconnect();
    for (const move of MOVES)
      window.addEventListener(move, stop, { capture: true, passive: true });
    return () => {
      stop();
      for (const move of MOVES)
        window.removeEventListener(move, stop, { capture: true });
    };
  }, [open, row, live]);
  return () => {
    pressed.current = true;
  };
}

/** The visits with a conversation open in the timeline, and what closes every one of some visits. */
export function useVisitTalks(task: TaskData) {
  const { talks, turn } = useTalks();
  return {
    talks: talks
      .map(partsOfTalk)
      .filter(({ n, place }) => turnsOf(task, n, place) > 0)
      .map(({ n }) => n),
    endTalks: (visits: readonly number[]) =>
      turn(
        talks.filter((talk) => visits.includes(partsOfTalk(talk).n)),
        false,
      ),
  };
}

export function VisitWorker(props: {
  readonly task: TaskData;
  /** The place of the visit among the task's, from 1. */
  readonly n: number;
  readonly visit: VisitData;
  readonly name: string;
  /** Its place among the workers of the visit, from 1, where there are several. */
  readonly place?: number;
  /** Which of those of its name it is, from 2. */
  readonly again?: number | undefined;
  readonly end: StageEnd;
  readonly now: string;
}) {
  const { task, n, visit, name, place, again, end, now } = props;
  const look = useWorkerLooks(task.factory.id)(name);
  const { talks, turn } = useTalks();
  const row = useRef<HTMLLIElement>(null);
  const worker = severalIn(visit)?.[(place ?? 1) - 1];
  const live =
    end === "run" && (worker === undefined || isAtWork(task, worker));
  const talk = talkOf(n, place);
  const turns = turnsOf(task, n, place);
  const open = turns > 0 && talks.includes(talk);
  const onOpen = useInSight(row, open, live);
  if (turns === 0) return <WorkerQuiet name={name} look={look} />;
  const of =
    stageName(visit.stage) + (visit.visit > 1 ? `, visit ${visit.visit}` : "");
  return (
    <WorkerTalk
      name={name}
      again={again}
      look={look}
      of={of}
      turns={plural(turns, "turn")}
      open={open}
      onTurn={() => {
        onOpen();
        turn([talk], !open);
      }}
      head={
        <>
          <StageName id={visit.stage} className="ofs-stage-name" />
          <StageAgain visit={visit.visit} />
        </>
      }
      row={row}
    >
      {open && (
        <Entries
          task={task}
          n={n}
          worker={place}
          label={`Conversation of ${place === undefined ? "" : `${workerName(name, again)}, `}${of}`}
          live={live}
          now={now}
        />
      )}
    </WorkerTalk>
  );
}
