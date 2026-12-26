/** What moving tasks says and shows, in a draft and in the queue: the menu, the card, the words after. */
import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { isStep, type QueueTarget } from "../../../src/app/act-queue.ts";
import type { MenuAction } from "../kit/action-menu.tsx";
import { numberText } from "../kit/format.ts";
import { alongText, type TasksByKey } from "./draft-model.ts";
import type { Movable } from "./draft-rows.tsx";
import { countText, type QueueActs } from "./queue-acts.ts";
import type { StepData } from "./queue-reads.ts";

/** A menu that is open, at the control that was pressed. */
export interface OpenMenu {
  readonly at: HTMLElement;
  readonly label: string;
  readonly actions: readonly MenuAction[];
}

const STEPS = {
  top: { label: "Move to top", icon: "top" },
  up: { label: "Move up", icon: "higher" },
  down: { label: "Move down", icon: "open" },
  end: { label: "Move to end", icon: "bottom" },
  backlog: { label: "Move to Backlog", icon: "box" },
} satisfies Record<string, Pick<MenuAction, "label" | "icon">>;

function wordsOf(to: QueueTarget): Pick<MenuAction, "label" | "icon"> {
  if (isStep(to)) return STEPS[to];
  const lane = "lane" in to ? to.lane : undefined;
  return { label: `Move to ${lane ?? "Queue"}`, icon: "on" };
}

/** The places the runtime names, each with how many come along. */
export const moveActions = (
  steps: readonly StepData[],
  onMove: (to: QueueTarget) => void,
  onReach?: (moved: readonly string[]) => void,
): MenuAction[] =>
  steps.map(({ to, moved }) => ({
    ...wordsOf(to),
    end: moved.length === 0 ? undefined : `+${numberText(moved.length)}`,
    // The handle may stand elsewhere then: the move brings the focus to it.
    takesFocus: true,
    onAct: () => onMove(to),
    onReach: () => onReach?.(moved),
  }));

/**
 * Gives the focus to a handle once what it moves is drawn where it now stands. `reveal` opens what a
 * task is folded in.
 */
export function useFollow(
  root: RefObject<HTMLElement | null>,
  reveal?: (key: string) => void,
) {
  const [went, go] = useState<{
    readonly grips: readonly string[];
    /** A task that may be in a feature that is closed. */
    readonly key?: string | undefined;
  }>();
  const open = useEffectEvent((key: string) => reveal?.(key));
  useEffect(() => {
    if (went === undefined) return;
    const all = [
      ...(root.current?.querySelectorAll<HTMLElement>("[data-grip]") ?? []),
    ];
    const [found] = went.grips.flatMap(
      (grip) => all.find(({ dataset }) => dataset["grip"] === grip) ?? [],
    );
    if (found !== undefined) return found.focus({ preventScroll: false });
    if (went.key === undefined) return;
    open(went.key);
    go({ grips: went.grips });
  }, [went, root]);
  return go;
}

/** Moves what is asked, says it with what came along, and leaves the focus on its handle. */
export function useMoves(given: {
  readonly acts: QueueActs;
  readonly byKey: TasksByKey;
  readonly root: RefObject<HTMLElement | null>;
  /** The name of the place they are moved to. */
  readonly placeOf: (moved: Movable, to: QueueTarget) => string;
  readonly reveal?: (key: string) => void;
}) {
  const { acts, byKey, root, placeOf, reveal } = given;
  const go = useFollow(root, reveal);
  const follow = ({ keys: [key], grip }: Movable) =>
    go({ grips: [grip, `task ${key}`], key });
  const move = async (moved: Movable, to: QueueTarget) => {
    const { keys, name } = moved;
    const word = placeOf(moved, to);
    const done = await acts.act({ act: "move", keys: [...keys], to });
    follow(moved);
    if (done === undefined) return;
    const along = done.moved;
    const count = keys.length + along.length;
    acts.say(done, {
      title:
        along.length === 0
          ? `Moved ${name}`
          : `Moved ${countText(count, "task")}`,
      word,
      along: along.length === 0 ? undefined : `with ${alongText(byKey, along)}`,
    });
  };
  return { move, follow, go };
}

/** The card under the pointer while something is dragged: what it is, and what comes along and why. */
export function Ghost(props: {
  readonly at: RefObject<HTMLDivElement | null>;
  readonly lifted: Movable;
  readonly stays: boolean;
  /** What would come along, in words, and how many. */
  readonly along?:
    | { readonly count: number; readonly text: string }
    | undefined;
}) {
  const { at, lifted, stays, along } = props;
  const own = lifted.keys.length;
  const count = along?.count ?? 0;
  return (
    <div
      ref={at}
      className="ofs-draft-ghost"
      data-more={own + count > 1 || undefined}
      aria-hidden="true"
    >
      <b>
        {lifted.name}
        {own > 1 && <span>{numberText(own)}</span>}
        {count > 0 && (
          <span className="ofs-draft-along">+{numberText(count)}</span>
        )}
      </b>
      {stays ? (
        <span>Stays where it is</span>
      ) : (
        along !== undefined && <span>{along.text}</span>
      )}
    </div>
  );
}
