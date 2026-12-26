/** One draft: what it is for, what changed in it, its tasks, and the way to commit it. */
import { type RefObject, useEffect, useRef, useState } from "react";
import { ActionMenu, type MenuAction } from "../kit/action-menu.tsx";
import { Button, IconButton } from "../kit/button.tsx";
import type { ToCopy } from "../kit/copied.tsx";
import { numberText } from "../kit/format.ts";
import { Icon, type IconName } from "../kit/icon.tsx";
import { Tooltip } from "../kit/tooltip.tsx";
import { goInside, useServices } from "../shell/services.ts";
import { CommitDialog } from "./commit-dialog.tsx";
import {
  blocksOf,
  byKeyOf,
  changesIn,
  countOf,
  tasksIn,
} from "./draft-model.ts";
import { Facts, When } from "./draft-words.tsx";
import {
  Feature,
  type InDraft,
  type Movable,
  type Step,
} from "./draft-rows.tsx";
import { NewsPill } from "./news.tsx";
import { NEXT, PROMPTS } from "./prompts.ts";
import { type Change, countText, type QueueActs } from "./queue-acts.ts";
import {
  type DraftData,
  draftsAddress,
  type QueueData,
  readSteps,
} from "./queue-reads.ts";
import { type DropAt, useLift } from "./use-lift.ts";
import "./drafts.css";

const STEPS = {
  top: { label: "Move to top", icon: "top" },
  up: { label: "Move up", icon: "higher" },
  down: { label: "Move down", icon: "open" },
  end: { label: "Move to end", icon: "bottom" },
} satisfies Record<Step, { label: string; icon: IconName }>;

const NEWS = ["new", "changed", "removed"] as const;

interface InPage {
  readonly factory: string;
  readonly queue: QueueData;
  readonly draft: DraftData;
  readonly acts: QueueActs;
}

/** The draft's name as a field, in its place. */
function Rename(
  props: InPage & {
    /** `here` when the reader is still at the field, and not gone on to something else. */
    readonly onDone: (here: boolean) => void;
  },
) {
  const { draft, acts, onDone } = props;
  // An agent may rename it meanwhile: a name nobody typed is not written over that.
  const [was] = useState(draft.name);
  const [name, write] = useState(was);
  const ended = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.select(), []);
  const save = async (here: boolean) => {
    if (ended.current) return;
    ended.current = true;
    const next = name.trim();
    if (next === "" || next === was) return onDone(here);
    const done = await acts.act({
      act: "rename-draft",
      draft: draft.id,
      name: next,
    });
    if (done !== undefined) return onDone(here);
    // Refused, and why is said: what was typed stays.
    ended.current = false;
  };
  return (
    <input
      ref={field}
      className="kit-input ofs-draft-rename"
      aria-label="Draft name"
      maxLength={200}
      value={name}
      onChange={({ target }) => write(target.value)}
      onBlur={() => void save(false)}
      onKeyDown={(event) => {
        if (event.key === "Enter") void save(true);
        if (event.key !== "Escape") return;
        event.stopPropagation();
        ended.current = true;
        onDone(true);
      }}
    />
  );
}

/** The menu that is open: at a handle with the steps, or at the draft's own button. */
interface Menu {
  readonly at: HTMLElement;
  readonly label: string;
  readonly actions: readonly MenuAction[];
}

/** Moves what is asked, says it, and leaves the focus on the handle of what moved. */
function useMoves(props: InPage & { root: RefObject<HTMLElement | null> }) {
  const { acts, draft, root } = props;
  const [went, go] = useState<{ readonly grip: string }>();
  useEffect(() => {
    if (went === undefined) return;
    const grips = root.current?.querySelectorAll<HTMLElement>("[data-grip]");
    [...(grips ?? [])]
      .find(({ dataset }) => dataset["grip"] === went.grip)
      ?.focus({ preventScroll: false });
  }, [went, root]);
  return async (
    { keys, name, grip }: Movable,
    to: Extract<Change, { act: "move" }>["to"],
  ) => {
    const done = await acts.act({ act: "move", keys: [...keys], to });
    go({ grip });
    if (done === undefined) return;
    const count = keys.length + done.moved.length;
    acts.say(done, {
      title:
        done.moved.length === 0
          ? `Moved ${name}`
          : `Moved ${countText(count, "task")}`,
      word: draft.name,
    });
  };
}

function Changes(props: InPage & { readonly onSeen: () => void }) {
  const { draft, acts, onSeen } = props;
  const changes = changesIn(draft);
  const words = `${countText(changes, "change")} since you last looked`;
  const seen = async () => {
    const done = await acts.act({ act: "seen", draft: draft.id });
    if (done !== undefined) onSeen();
  };
  return (
    <>
      <span role="status" className="kit-spoken">
        {changes > 0 && words}
      </span>
      {changes > 0 && (
        <section className="ofs-draft-changes" aria-label="Changes">
          <b>{words}</b>
          <span className="ofs-draft-pills">
            {NEWS.map(
              (of) =>
                draft.news[of] > 0 && (
                  <NewsPill key={of} of={of} count={draft.news[of]} />
                ),
            )}
          </span>
          {acts.may === true && (
            <Button size="small" onClick={() => void seen()}>
              Mark as seen
            </Button>
          )}
        </section>
      )}
    </>
  );
}

const Bare = (props: { readonly onAsk: (at: HTMLElement) => void }) => (
  <div className="ofs-drafts-none">
    <p>No tasks yet</p>
    <Button
      size="small"
      onClick={({ currentTarget }) => props.onAsk(currentTarget)}
    >
      <Icon name="copy" size="small" />
      Continue with agent
    </Button>
  </div>
);

function Tasks(
  props: InPage & {
    readonly root: RefObject<HTMLElement | null>;
    readonly onTask: InDraft["onTask"];
    readonly onMenu: (menu: Menu) => void;
  },
) {
  const { factory, queue, draft, acts, root, onTask, onMenu } = props;
  const { ask } = useServices();
  const [closed, close] = useState<ReadonlySet<string>>(new Set());
  const byKey = byKeyOf(queue);
  const own = tasksIn(byKey, draft.tasks);
  const order = own.flatMap(({ key, removed }) => (removed ? [] : [key]));
  const may = acts.may === true;
  const move = useMoves(props);
  const lift = useLift({
    root,
    order,
    may,
    onDrop: (moved: Movable, to: DropAt) => void move(moved, to),
  });
  const steps = async (at: HTMLElement, of: Movable) => {
    const can = await readSteps(ask, factory, of.keys).catch(() => []);
    if (can.length === 0) return;
    onMenu({
      at,
      label: `Move ${of.name}`,
      actions: can.map(({ to, moved }) => ({
        ...STEPS[to],
        end: moved.length === 0 ? undefined : `+${numberText(moved.length)}`,
        // The handle may stand elsewhere then: the move brings the focus to it.
        takesFocus: true,
        onAct: () => void move(of, to),
      })),
    });
  };
  const inDraft: InDraft = {
    byKey,
    may,
    first: order[0],
    lifted: new Set(lift.lifted?.keys),
    isOpen: (block) => !closed.has(block),
    turn: (block) => {
      const next = new Set(closed);
      if (!next.delete(block)) next.add(block);
      close(next);
    },
    onTask,
    onStep: (moved, to) => void move(moved, to),
    onMenu: (at, moved) => void steps(at, moved),
  };
  const { lifted, stays, ghost, onPointerDown } = lift;
  return (
    <div
      className="ofs-draft-features"
      data-dragging={lifted !== undefined || undefined}
      data-may={may || undefined}
      onPointerDown={onPointerDown}
    >
      {blocksOf(own).map((block) => (
        <Feature key={block.id} block={block} draft={inDraft} />
      ))}
      {lifted !== undefined && (
        <div ref={ghost} className="ofs-draft-ghost" aria-hidden="true">
          <b>
            {lifted.name}
            {lifted.keys.length > 1 && (
              <span>{numberText(lifted.keys.length)}</span>
            )}
          </b>
          {stays && <span>Stays where it is</span>}
        </div>
      )}
    </div>
  );
}

/** Off, with the reason, where there is nothing to commit or the reader may not. */
function CommitButton(props: {
  readonly may: QueueActs["may"];
  readonly tasks: number;
  readonly onPress: () => void;
}) {
  const { may, tasks, onPress } = props;
  const none = tasks === 0 ? "This draft has no task to commit" : undefined;
  const off = may === true ? none : (may ?? "");
  const button = (
    <Button
      look="primary"
      size="small"
      aria-disabled={off !== undefined}
      onClick={() => {
        if (off === undefined) onPress();
      }}
    >
      Commit
    </Button>
  );
  return off === undefined ? button : <Tooltip text={off}>{button}</Tooltip>;
}

interface Asks {
  /** Copies the prompt that has an agent go on with the draft. */
  readonly onAsk: (at: HTMLElement) => void;
  readonly onMenu: (menu: Menu) => void;
}

/** Its name, its menu and the way to commit it. */
function Head(
  props: InPage &
    Asks & {
      readonly tasks: number;
      readonly heading: RefObject<HTMLHeadingElement | null>;
      readonly onCommit: () => void;
    },
) {
  const { factory, draft, acts, tasks, heading, onAsk, onMenu, onCommit } =
    props;
  const { addresses } = useServices();
  const [renaming, rename] = useState(false);
  const discard = async () => {
    const done = await acts.act({ act: "discard-draft", draft: draft.id });
    if (done === undefined) return;
    acts.say(done, { title: `Deleted ${draft.name}`, word: "Drafts" });
    goInside(draftsAddress(factory), addresses);
  };
  const more = (at: HTMLElement) => {
    const again: MenuAction = {
      label: "Continue with agent",
      icon: "copy",
      onAct: () => onAsk(at),
    };
    const all: MenuAction[] = [
      {
        label: "Rename",
        icon: "pencil",
        takesFocus: true,
        onAct: () => rename(true),
      },
      again,
      { label: "Delete draft", icon: "bin", onAct: () => void discard() },
    ];
    onMenu({ at, label: "Draft", actions: acts.may === true ? all : [again] });
  };
  return (
    <div className="ofs-draft-head">
      {renaming ? (
        <Rename
          {...props}
          onDone={(here) => {
            rename(false);
            // The name is drawn again before the next frame.
            if (here) requestAnimationFrame(() => heading.current?.focus());
          }}
        />
      ) : (
        <h2 ref={heading} tabIndex={-1}>
          {draft.name}
        </h2>
      )}
      <IconButton
        label="Draft menu"
        icon={<Icon name="dots" />}
        aria-haspopup="menu"
        onClick={({ currentTarget }) => more(currentTarget)}
      />
      <CommitButton may={acts.may} tasks={tasks} onPress={onCommit} />
    </div>
  );
}

export function DraftPage(
  props: InPage & {
    readonly root: RefObject<HTMLDivElement | null>;
    readonly onTask: InDraft["onTask"];
    readonly onCopy: (asked: ToCopy) => void;
  },
) {
  const { factory, queue, draft, acts, root, onTask, onCopy } = props;
  const [committing, commit] = useState(false);
  // What the menu said stays drawn while it fades.
  const [menu, hold] = useState<Menu>();
  const [opened, show] = useState(false);
  const open = (next: Menu) => {
    hold(next);
    show(true);
  };
  const heading = useRef<HTMLHeadingElement>(null);
  const own = tasksIn(byKeyOf(queue), draft.tasks);
  const count = countOf(own);
  const onAsk = (at: HTMLElement) =>
    onCopy({
      at,
      text: PROMPTS.continueDraft({
        factory: queue.factory.name,
        draft: draft.name,
      }),
      next: NEXT.change,
    });
  return (
    <div className="ofs-draft">
      <a className="ofs-drafts-back" href={draftsAddress(factory)}>
        <Icon name="previous" size="small" />
        <span>Drafts</span>
      </a>
      <Head
        {...props}
        tasks={count.tasks}
        heading={heading}
        onAsk={onAsk}
        onMenu={open}
        onCommit={() => commit(true)}
      />
      {draft.about !== null && draft.about !== "" && (
        <p className="ofs-draft-about">{draft.about}</p>
      )}
      <p className="ofs-draft-facts">
        <When draft={draft} now={queue.now} />
        {count.tasks > 0 && <Facts count={count} />}
      </p>
      <Changes {...props} onSeen={() => heading.current?.focus()} />
      {own.length === 0 ? (
        <Bare onAsk={onAsk} />
      ) : (
        <Tasks {...props} root={root} onTask={onTask} onMenu={open} />
      )}
      <ActionMenu
        open={opened}
        at={menu?.at ?? null}
        label={menu?.label ?? ""}
        actions={menu?.actions ?? []}
        onClose={() => show(false)}
      />
      <CommitDialog
        open={committing}
        onClose={() => commit(false)}
        factory={factory}
        queue={queue}
        draft={draft}
        acts={acts}
      />
    </div>
  );
}
