/**
 * One thing of the drawing: a stage's card, the head and the frame of a scope, a start or an end.
 * Each is one button, called by all that its marks say, so the marks themselves are for the eye. A mark says its words to the pointer; all
 * of them are shown together when the keyboard comes to the card.
 */
import { type ReactNode, type RefObject } from "react";
import type { DiagramNode } from "./diagram-marks.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { StageTile } from "./inspector.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

const many = (count: number, one: string, more: string) =>
  `${count} ${count === 1 ? one : more}`;

const DECIDES = "A person decides";
const DECIDES_INSIDE = "A person decides inside";

/** What each mark of a card says, those that are there. */
function wordsOf(node: DiagramNode) {
  const { running = 0, waiting = 0, ahead = 0, back = 0 } = node;
  return {
    running: running > 0 ? many(running, "task here", "tasks here") : "",
    waiting: waiting > 0 ? `${waiting} waiting on a person` : "",
    ahead:
      ahead > 0 ? many(ahead, "way to skip ahead", "ways to skip ahead") : "",
    back: back > 0 ? many(back, "way back", "ways back") : "",
  };
}

/** The checkpoints in words, for the name of what they are at. */
const checkpointWords = (names: readonly string[] = []) =>
  names.length === 0
    ? ""
    : `${names.length === 1 ? "checkpoint" : "checkpoints"} ${names.join(", ")}`;

/** All that is said of a node beside its name, in the order it is seen. */
export function saidOf(node: DiagramNode): string[] {
  const { running, waiting, ahead, back } = wordsOf(node);
  const next = node.next?.lines.join(" ");
  return [
    node.note ?? "",
    running,
    waiting,
    next === undefined ? "" : `goes on to ${next}`,
    ahead,
    back,
    node.decides === true ? DECIDES.toLowerCase() : "",
    node.decidesInside === true ? DECIDES_INSIDE.toLowerCase() : "",
    checkpointWords(node.checkpoints),
    node.tag === undefined ? "" : `group ${node.tag.lines.join(" ")}`,
  ].filter((part) => part !== "");
}

interface Drawn {
  readonly node: DiagramNode;
  /** Where a tooltip is drawn: outside of what is made larger and smaller. */
  readonly over: RefObject<HTMLElement | null>;
}

/** A mark with its count, which says its words to the pointer. */
const Mark = (props: {
  readonly over: Drawn["over"];
  readonly words: string;
  readonly count: number;
  readonly icon?: IconName;
  readonly now?: "run" | "wait";
}) =>
  props.words === "" ? null : (
    <Tooltip text={props.words} within={props.over} side="bottom" passesEscape>
      <span
        className="kit-diagram-mark"
        data-now={props.now}
        aria-hidden="true"
      >
        {props.icon !== undefined && <Icon name={props.icon} />}
        {props.count}
      </span>
    </Tooltip>
  );

export const Now = ({ node, over }: Drawn) => {
  const words = wordsOf(node);
  return (
    <>
      <Mark
        over={over}
        words={words.running}
        count={node.running ?? 0}
        now="run"
      />
      <Mark
        over={over}
        words={words.waiting}
        count={node.waiting ?? 0}
        now="wait"
      />
    </>
  );
};

/** On a closed scope or group: a person decides at a stage it holds. */
export const Hand = ({ node, over }: Drawn) =>
  node.decidesInside === true ? (
    <Tooltip text={DECIDES_INSIDE} within={over} side="bottom" passesEscape>
      <span className="kit-diagram-mark" data-hand="true" aria-hidden="true">
        <Icon name="gate" />
      </span>
    </Tooltip>
  ) : null;

/** The marks at the end of a card or of a scope's head. */
const Marks = ({ node, over }: Drawn) => {
  const words = wordsOf(node);
  return (
    <span className="kit-diagram-marks">
      {node.decides !== true && <Now node={node} over={over} />}
      <Mark
        over={over}
        words={words.ahead}
        count={node.ahead ?? 0}
        icon="ahead"
      />
      <Mark
        over={over}
        words={words.back}
        count={node.back ?? 0}
        icon="return"
      />
      <Hand node={node} over={over} />
    </span>
  );
};

const Strip = ({ node, over }: Drawn) => (
  <span className="kit-diagram-strip" aria-hidden="true">
    <Icon name="gate" />
    <span className="kit-diagram-decides">{DECIDES}</span>
    <Now node={node} over={over} />
  </span>
);

/** The lines of one name: the stylesheet keeps their breaks. */
const lined = (lines: readonly string[]) => lines.join("\n");

const Next = ({ lines }: { readonly lines: readonly string[] }) => (
  <span className="kit-diagram-next">
    <Icon name="on" />
    <span>{lined(lines)}</span>
  </span>
);

/** The tag with a flag on the lower edge of what a task leaves by a checkpoint. */
function Checkpoints({ names }: { readonly names: readonly string[] }) {
  const [first, ...others] = names;
  if (first === undefined) return null;
  return (
    <span className="kit-diagram-checkpoint" title={checkpointWords(names)}>
      <Icon name="flag" />
      <span className="kit-diagram-checkpoint-name">{first}</span>
      {others.length > 0 && <span>+{others.length}</span>}
    </span>
  );
}

/** The name of a scope or a group, which is words and no identifier. */
export const BlockName = ({ name }: Pick<DiagramNode, "name">) => (
  <span className="kit-diagram-name" data-block="true" aria-hidden="true">
    {lined(name)}
  </span>
);

/** What a closed scope or group is called, and how many stages it holds. */
export const BlockWords = ({ name, note }: DiagramNode) => (
  <>
    <BlockName name={name} />
    {note !== undefined && <span className="kit-diagram-note">{note}</span>}
  </>
);

function Face({ node, over }: Drawn) {
  const { next, name, open } = node;
  if (node.drawn === "pill")
    return <span aria-hidden="true">{node.name.join(" ")}</span>;
  if (node.drawn === "box")
    return (
      <>
        <Icon name={node.icon} />
        <BlockName name={name} />
      </>
    );
  return (
    <>
      <span className="kit-diagram-face" aria-hidden="true">
        {open === undefined && (
          <StageTile
            icon={node.icon}
            hue={node.hue ?? "neutral"}
            small={node.small === true}
          />
        )}
        <span className="kit-diagram-words" data-beside={node.noteBeside}>
          {open === undefined ? (
            <span className="kit-diagram-name">{lined(name)}</span>
          ) : (
            <BlockWords {...node} />
          )}
          {next?.beside === false && <Next lines={next.lines} />}
          {node.marksUnder === true && <Marks node={node} over={over} />}
        </span>
        {next?.beside === true && <Next lines={next.lines} />}
        {node.marksUnder !== true && <Marks node={node} over={over} />}
      </span>
      {node.decides === true && <Strip node={node} over={over} />}
    </>
  );
}

/** The button that shows what a scope holds, or draws it as a card. */
const Toggle = (props: {
  readonly name: string;
  readonly open: boolean;
  readonly over: Drawn["over"];
  readonly onToggle: () => void;
}) => (
  <Tooltip
    text={props.open ? "Close" : "Show its stages"}
    within={props.over}
    side="bottom"
    passesEscape
  >
    <button
      type="button"
      className="kit-diagram-toggle"
      aria-expanded={props.open}
      aria-label={`The stages of ${props.name}`}
      onClick={props.onToggle}
    >
      <RecordIcon name={props.open ? "gather" : "spread"} />
    </button>
  </Tooltip>
);

/** The frame of an open scope, under the lines that run through it. */
export const Frame = ({
  node,
  over,
  selected,
}: Drawn & { readonly selected: boolean }) => (
  <div
    className="kit-diagram-frame"
    data-group={node.drawn === "group"}
    data-near={node.near === true}
    data-selected={selected}
    aria-hidden="true"
    style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
  >
    {node.decides === true && (
      <span
        className="kit-diagram-frame-strip"
        style={{ paddingInlineStart: node.inset }}
      >
        <Strip node={node} over={over} />
      </span>
    )}
    <Checkpoints names={node.checkpoints ?? []} />
  </div>
);

export function Node(
  props: Drawn & {
    readonly selected: boolean;
    readonly onSelect: (id: string) => void;
    readonly onToggle: ((id: string) => void) | undefined;
  },
) {
  const { node, over, selected, onSelect, onToggle } = props;
  const { x, y, w, h, drawn, open } = node;
  const box = drawn === "box";
  const name = node.name.join(" ");
  const said = saidOf(node);
  const called = node.what === name ? name : `${node.what} ${name}`;
  const face: ReactNode = (
    <button
      type="button"
      className={`kit-diagram-${box ? "head" : drawn}`}
      data-small={node.small === true}
      data-near={node.near === true}
      data-id={node.id}
      title={node.known !== name ? node.known : undefined}
      aria-pressed={selected}
      onClick={() => onSelect(node.id)}
    >
      <span className="kit-spoken">{[called, ...said].join(", ")}</span>
      <Face node={node} over={over} />
    </button>
  );
  return (
    <div
      className="kit-diagram-node"
      data-drawn={drawn}
      style={{
        left: x,
        top: y,
        width: w,
        // A box is drawn by its frame: over the lines there is its head alone.
        height: box ? undefined : h,
        paddingInlineStart: box ? node.inset : undefined,
      }}
    >
      {node.tag !== undefined && (
        <span
          className="kit-diagram-tag"
          aria-hidden="true"
          style={{ insetInlineStart: node.tag.x }}
        >
          {lined(node.tag.lines)}
        </span>
      )}
      {said.length === 0 ? (
        face
      ) : (
        <Tooltip
          text={said.join(" · ")}
          within={over}
          side="bottom"
          passesEscape
          when={(card) => card.matches(":focus-visible")}
        >
          {face}
        </Tooltip>
      )}
      {open !== undefined && onToggle !== undefined && (
        <Toggle
          name={name}
          open={open}
          over={over}
          onToggle={() => onToggle(node.id)}
        />
      )}
      {box && <Marks node={node} over={over} />}
      {!box && <Checkpoints names={node.checkpoints ?? []} />}
    </div>
  );
}
