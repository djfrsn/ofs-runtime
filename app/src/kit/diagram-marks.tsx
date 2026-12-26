/**
 * What a diagram is drawn of: a stage as a card, a scope as a box around others, a start and an
 * end, and the lines between them, each at the place it is given.
 */
import type { IconName } from "./icon.tsx";

/** A tint for the icon of a stage. It only helps to tell stages apart: the name says which it is. */
/** The four of the design's stages and none; then the six tints of a tile, by their tokens' names, which a factory may choose. */
export type Hue =
  | "triage"
  | "spec"
  | "implement"
  | "security"
  | "neutral"
  | "ok"
  | "gate"
  | "tile-teal"
  | "tile-sand"
  | "tile-plum"
  | "tile-slate"
  | "tile-blue"
  | "tile-rose";

interface Place {
  readonly x: number;
  readonly y: number;
}

export interface DiagramNode extends Place {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  /**
   * A start or an end; a stage's card; a scope as a box around what it holds; a group, which
   * `open` says is a box or a card, and which a press opens or closes and never chooses.
   */
  readonly drawn: "pill" | "card" | "box" | "group";
  /** What it is, read with its name: "Stage". */
  readonly what: string;
  /** Its name in the lines it is drawn in: the caller made room for them. */
  readonly name: readonly string[];
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly icon: IconName;
  readonly hue?: Hue | undefined;
  /** Over its card, for one that stands outside its group: the group's name. */
  readonly tag?:
    | { readonly x: number; readonly lines: readonly string[] }
    | undefined;
  /** Beside the path: a smaller card. */
  readonly small?: boolean;
  /** Its marks have a line of their own under the name. */
  readonly marksUnder?: boolean;
  /** Of a box: how far in its name begins. */
  readonly inset?: number;
  /** Quiet, of a closed scope or group: "5 stages". Under its name, or beside it. */
  readonly note?: string | undefined;
  readonly noteBeside?: boolean | undefined;
  /** A person's answer there picks the way on: a strip says so. */
  readonly decides?: boolean;
  /** The same at a stage that a closed scope or group holds: a hand among its marks. */
  readonly decidesInside?: boolean;
  /** How many ways lead back from it, and how many skip ahead. */
  readonly back?: number;
  readonly ahead?: number;
  /** The tasks at it now: those under way, and those that wait on a person. */
  readonly running?: number;
  readonly waiting?: number;
  /** Where it goes next, for one that no line leads on from: beside its name, or under it. */
  readonly next?:
    | { readonly beside: boolean; readonly lines: readonly string[] }
    | undefined;
  /** The checkpoints a task comes to when it leaves here, by name. */
  readonly checkpoints?: readonly string[] | undefined;
  /** A scope or a group: whether what it holds is drawn. A button changes that. */
  readonly open?: boolean | undefined;
  /** A way leads there from what is chosen. */
  readonly near?: boolean;
}

export interface DiagramLine {
  readonly id: string;
  readonly points: readonly Place[];
  /** The path is drawn stronger than any other way. */
  readonly look: "path" | "side";
  readonly dashed: boolean;
  /** `strong` leaves what is chosen; `pointed` is the one that is pointed at in a list. */
  readonly state?: "strong" | "pointed" | "quiet" | undefined;
}

const CORNER = 8;
/** How far before the thing it leads to a line ends. */
const SHORT = 2;

/** The points of a line, the last of them a little before what the line leads to. */
function shortOf(points: DiagramLine["points"]): readonly Place[] {
  const last = points.at(-1);
  const before = points.at(-2);
  if (last === undefined || before === undefined) return points;
  return [
    ...points.slice(0, -1),
    {
      x: last.x - SHORT * Math.sign(last.x - before.x),
      y: last.y - SHORT * Math.sign(last.y - before.y),
    },
  ];
}

/** The path of a line of straight parts, its corners rounded. */
export function pathOf(given: DiagramLine["points"]): string {
  const points = shortOf(given);
  const [first, ...rest] = points;
  if (first === undefined) return "";
  let d = `M${first.x} ${first.y}`;
  rest.forEach((point, i) => {
    const next = rest[i + 1];
    const before = points[i] ?? first;
    if (next === undefined) {
      d += `L${point.x} ${point.y}`;
      return;
    }
    const toward = (to: Place) => {
      const length = Math.abs(to.x - point.x) + Math.abs(to.y - point.y);
      const by = Math.min(CORNER, length / 2) / (length || 1);
      return {
        x: point.x + (to.x - point.x) * by,
        y: point.y + (to.y - point.y) * by,
      };
    };
    const a = toward(before);
    const b = toward(next);
    d += `L${a.x} ${a.y}Q${point.x} ${point.y} ${b.x} ${b.y}`;
  });
  return d;
}

/** The head of an arrow in each strength a line has. */
const HEADS = ["path", "side", "strong"] as const;

/** The arrow of a line, by its strength. */
const headOf = ({ state, look }: DiagramLine) => {
  if (state === "strong" || state === "pointed") return "strong";
  return state === "quiet" ? "side" : look;
};

/** Every line of the drawing: under the cards, and over the boxes the path runs through. */
export function Lines(props: {
  /** Unique on the page: the lines name their arrows by it. */
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly lines: readonly DiagramLine[];
}) {
  const { id, width, height } = props;
  return (
    <svg
      className="kit-diagram-lines"
      aria-hidden="true"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      <defs>
        {HEADS.map((head) => (
          <marker
            key={head}
            id={`${id}-${head}`}
            className="kit-diagram-arrow"
            data-head={head}
            markerWidth="8"
            markerHeight="8"
            markerUnits="userSpaceOnUse"
            refX="5.5"
            refY="3"
            orient="auto"
          >
            <path d="M0 0 5.5 3 0 6z" />
          </marker>
        ))}
      </defs>
      {props.lines.map((line) => (
        <path
          key={line.id}
          className="kit-diagram-line"
          data-line={line.id}
          data-look={line.look}
          data-dashed={line.dashed}
          data-state={line.state}
          d={pathOf(line.points)}
          markerEnd={`url(#${id}-${headOf(line)})`}
        />
      ))}
    </svg>
  );
}
