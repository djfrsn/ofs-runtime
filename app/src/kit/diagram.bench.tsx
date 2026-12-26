import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Diagram, type DiagramLine, type DiagramNode } from "./diagram.tsx";
import { UNBROKEN } from "./samples.ts";

const NODES: readonly DiagramNode[] = [
  {
    id: "start",
    drawn: "pill",
    name: ["Start"],
    what: "Start",
    icon: "start",
    x: 134,
    y: 8,
    w: 88,
    h: 32,
  },
  {
    id: "work",
    drawn: "box",
    name: ["Work"],
    what: "Scope",
    icon: "blueprint",
    inset: 12,
    back: 1,
    open: true,
    x: 28,
    y: 66,
    w: 300,
    h: 226,
  },
  {
    id: "triage",
    drawn: "card",
    name: ["Triage"],
    what: "Stage",
    icon: "triage",
    hue: "triage",
    ahead: 1,
    running: 2,
    x: 44,
    y: 104,
    w: 268,
    h: 46,
  },
  {
    id: "spec",
    drawn: "card",
    name: ["Spec"],
    what: "Stage",
    icon: "spec",
    hue: "spec",
    back: 2,
    waiting: 1,
    decides: true,
    x: 44,
    y: 194,
    w: 268,
    h: 80,
  },
  {
    id: "look",
    drawn: "card",
    name: ["Look around"],
    what: "Stage",
    icon: "stage",
    small: true,
    x: 372,
    y: 150,
    w: 178,
    h: 40,
  },
  {
    id: "end",
    drawn: "pill",
    name: ["End"],
    what: "End",
    icon: "end",
    x: 134,
    y: 318,
    w: 88,
    h: 32,
  },
  {
    id: "broken",
    drawn: "card",
    name: ["Broken"],
    what: "Stage",
    icon: "stage",
    next: { beside: true, lines: ["Triage"] },
    x: 44,
    y: 408,
    w: 268,
    h: 46,
  },
];

const LINES: readonly DiagramLine[] = [
  {
    id: "a",
    look: "path",
    dashed: false,
    points: [
      { x: 178, y: 40 },
      { x: 178, y: 104 },
    ],
  },
  {
    id: "b",
    look: "path",
    dashed: false,
    points: [
      { x: 178, y: 150 },
      { x: 178, y: 194 },
    ],
  },
  {
    id: "c",
    look: "path",
    dashed: false,
    points: [
      { x: 178, y: 274 },
      { x: 178, y: 318 },
    ],
  },
  {
    id: "d",
    look: "side",
    dashed: false,
    points: [
      { x: 312, y: 136 },
      { x: 461, y: 136 },
      { x: 461, y: 150 },
    ],
  },
  {
    id: "e",
    look: "side",
    dashed: false,
    points: [
      { x: 461, y: 190 },
      { x: 461, y: 208 },
      { x: 312, y: 208 },
    ],
  },
  {
    id: "f",
    look: "side",
    dashed: true,
    points: [
      { x: 44, y: 216 },
      { x: 12, y: 216 },
      { x: 12, y: 118 },
      { x: 44, y: 118 },
    ],
  },
];

const HEADINGS = [{ x: 44, y: 384, text: "Other starts" }];

function Drawn(props: {
  readonly chosen?: string;
  readonly nodes?: readonly DiagramNode[];
  readonly lines?: readonly DiagramLine[];
}) {
  const [chosen, setChosen] = useHeld(props.chosen);
  const [all, setAll] = useHeld(true);
  return (
    <div className="bench-stage" data-size="large">
      <Diagram
        label="A made-up blueprint"
        width={564}
        height={472}
        nodes={props.nodes ?? NODES}
        lines={props.lines ?? LINES}
        headings={HEADINGS}
        selected={chosen}
        onSelect={setChosen}
        onToggle={() => {}}
        all={{ on: all, onChange: setAll }}
      />
    </div>
  );
}

const stateOf = (id: string): DiagramLine["state"] => {
  if (id === "d") return "pointed";
  return id === "b" ? "strong" : "quiet";
};

/** The checkpoints of the state that has some: one, several, and one whose name is cut. */
const AT = new Map([
  ["triage", [UNBROKEN]],
  ["spec", ["ready-for-review", "checked"]],
  ["work", ["change-made"]],
]);

const CLOSED_GROUP: DiagramNode = {
  id: "group",
  drawn: "group",
  open: false,
  name: ["Repair"],
  what: "Group",
  icon: "blueprint",
  note: "3 stages",
  running: 2,
  waiting: 1,
  decides: true,
  x: 44,
  y: 408,
  w: 268,
  h: 56,
};

const DIAGRAM_STATES: readonly BenchState[] = [
  ...touched("drawing", () => <Drawn />),
  {
    name: "a stage chosen, and one of its ways pointed at",
    draw: () => (
      <Drawn
        chosen="triage"
        nodes={NODES.map((node) => ({
          ...node,
          near: node.id === "spec" || node.id === "look",
        }))}
        lines={LINES.map((line) => ({ ...line, state: stateOf(line.id) }))}
      />
    ),
  },
  { name: "a scope chosen", draw: () => <Drawn chosen="work" /> },
  {
    name: "a scope closed",
    draw: () => (
      <Drawn
        nodes={NODES.filter(({ id }) => id !== "triage" && id !== "spec").map(
          (node) =>
            node.id === "work"
              ? {
                  ...node,
                  drawn: "card" as const,
                  note: "2 stages",
                  open: false,
                  x: 44,
                  w: 268,
                  h: 56,
                }
              : node,
        )}
        lines={LINES.slice(0, 1).map((line) => ({
          ...line,
          points: [
            { x: 178, y: 40 },
            { x: 178, y: 66 },
          ],
        }))}
      />
    ),
  },
  {
    name: "checkpoints at stages and at a scope",
    draw: () => (
      <Drawn
        nodes={NODES.map((node) => ({
          ...node,
          checkpoints: AT.get(node.id),
        }))}
      />
    ),
  },
  {
    name: "a name in several lines",
    draw: () => (
      <Drawn
        nodes={NODES.map((node) =>
          node.id === "broken"
            ? {
                ...node,
                name: ["A name that takes", "more than one line"],
                next: { beside: false, lines: ["Triage, Look around"] },
                h: 82,
              }
            : node,
        )}
      />
    ),
  },
  {
    name: "a group open, one closed, and the label of a stage outside",
    draw: () => (
      <Drawn
        nodes={NODES.flatMap((node) => {
          if (node.id === "work")
            return [{ ...node, drawn: "group" as const, what: "Group" }];
          if (node.id === "look")
            return [{ ...node, tag: { x: 2, lines: ["Look first"] } }];
          if (node.id === "broken") return [CLOSED_GROUP];
          return [node];
        })}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // The drawing of a blueprint and the panel beside it, which the Blueprint page brought.
  {
    id: "diagram",
    title: "Diagram",
    order: 480,
    states: DIAGRAM_STATES,
    on: ["canvas"],
  },
];
