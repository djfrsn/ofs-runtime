/**
 * At the head of the box of a message: the name of the worker it goes to, which is a menu of every
 * worker the task has, and what that worker is doing now.
 */
import { Menu } from "@base-ui/react/menu";
import { type RefObject, useRef } from "react";
import { AgentMark, ModelName } from "./agent-mark.tsx";
import "./menu.css";
import { RecordIcon } from "./record-icon.tsx";
import "./reply.css";
import { workerName } from "./stage-words.ts";
import { StateMark } from "./state-mark.tsx";
import { WorkerIcon, type WorkerLook } from "./worker-icon.tsx";

/** How whom a message goes to is named; where no worker is known the words for that stay. */
export const replyName = (to: string) =>
  to.includes(" ") ? to : workerName(to);

/** A worker a message can go to. */
interface ReplyWorker {
  readonly name: string;
  /** Its agent, by the name in the factory's files. */
  readonly adapter?: string | undefined;
  /** The id of its model, which is shown by its everyday name. */
  readonly model?: string | undefined;
  readonly working: boolean;
  /** What it is doing: "Working now", "Worked 24m ago". */
  readonly doing: string;
}

const Mark = ({ adapter }: Pick<ReplyWorker, "adapter">) =>
  adapter === undefined ? null : <AgentMark adapter={adapter} />;

const Doing = ({ working, doing }: Pick<ReplyWorker, "working" | "doing">) => (
  <span className="ofs-reply-doing">
    <StateMark state={working ? "run" : "none"} live={working} />
    {doing}
  </span>
);

const To = (props: { readonly to: string; readonly look: WorkerLook }) => (
  <>
    <span>To</span>
    <WorkerIcon look={props.look} size={16} />
    <span className="ofs-reply-name" title={props.to}>
      {replyName(props.to)}
    </span>
  </>
);

const Choice = (props: {
  readonly worker: ReplyWorker;
  readonly look: WorkerLook;
  readonly onClick: () => void;
}) => {
  const { name, adapter, model, working, doing } = props.worker;
  return (
    <Menu.RadioItem
      value={name}
      label={replyName(name)}
      closeOnClick
      className="ofs-reply-worker"
      onClick={props.onClick}
    >
      <WorkerIcon look={props.look} size={16} />
      <span className="ofs-reply-name" title={name}>
        {replyName(name)}
      </span>
      <span className="ofs-reply-model">
        <Mark adapter={adapter} />
        {model !== undefined && <ModelName id={model} />}
      </span>
      <Doing working={working} doing={doing} />
    </Menu.RadioItem>
  );
};

export interface ReplyToProps {
  /** Whom it goes to. */
  readonly to: string;
  /** Everybody it can go to; without any the name is no menu. */
  readonly workers: readonly ReplyWorker[];
  /** How each is drawn before its name. */
  readonly lookOf: (name: string) => WorkerLook;
  readonly onTo: (name: string) => void;
}

export function ReplyTo(
  props: ReplyToProps & {
    /** Nobody else can be chosen while the message is sent. */
    readonly sending: boolean;
    /** The box the menu hangs from, and is as wide as. */
    readonly box: RefObject<HTMLElement | null>;
    /** Where one writes on once somebody is chosen. */
    readonly words: RefObject<HTMLElement | null>;
  },
) {
  const { to, workers, lookOf, onTo, sending, box, words } = props;
  const place = useRef<HTMLDivElement>(null);
  const chose = useRef(false);
  if (workers.length === 0)
    return (
      <div className="ofs-reply-head">
        <span className="ofs-reply-to">
          <To to={to} look={lookOf(to)} />
        </span>
      </div>
    );
  const worker = workers.find(({ name }) => name === to);
  return (
    <div className="ofs-reply-head">
      <Menu.Root
        modal={false}
        disabled={sending}
        onOpenChange={(open) => {
          if (open) chose.current = false;
        }}
        // The menu takes letters as soon as it is open, and moves the focus to the worker only at
        // the next frame. Until then Enter would press the button and close it with nobody chosen.
        onItemHighlighted={(item, { reason }) => {
          if (reason !== "pointer") item?.focus({ preventScroll: true });
        }}
      >
        <Menu.Trigger className="ofs-reply-to">
          <To to={to} look={lookOf(to)} />
          <RecordIcon name="unfold" />
        </Menu.Trigger>
        {/* Beside its button: it may not stand outside the page's landmarks. */}
        <div ref={place} className="kit-menu-place" />
        <Menu.Portal container={place}>
          <Menu.Positioner
            className="kit-place"
            positionMethod="fixed"
            align="start"
            anchor={box}
          >
            <Menu.Popup
              className="kit-popup ofs-reply-workers"
              finalFocus={() => (chose.current ? words.current : true)}
            >
              <Menu.RadioGroup
                aria-label="Send to"
                value={to}
                onValueChange={(next: unknown) => onTo(String(next))}
              >
                {workers.map((one) => (
                  <Choice
                    key={one.name}
                    worker={one}
                    look={lookOf(one.name)}
                    onClick={() => {
                      chose.current = true;
                    }}
                  />
                ))}
              </Menu.RadioGroup>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {worker !== undefined && (
        <Doing working={worker.working} doing={worker.doing} />
      )}
    </div>
  );
}
