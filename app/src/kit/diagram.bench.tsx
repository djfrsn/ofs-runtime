import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import {
  Diagram,
  type DiagramCard,
  type DiagramLine,
  type DiagramNode,
} from "./diagram.tsx";
import { UNBROKEN } from "./samples.ts";

const NODES: readonly DiagramNode[] = [
  {
    id: "start",
    name: "Start",
    what: "Start",
    icon: "start",
    note: "Orchestrated by foreman",
    x: 124,
    y: 8,
    w: 264,
    h: 52,
  },
  {
    id: "triage",
    name: "triage",
    what: "Stage",
    icon: "triage",
    hue: "triage",
    counted: true,
    count: "12 tasks",
    mark: "warn",
    markWords: "1 task here, 1 waiting on a person",
    x: 140,
    y: 124,
    w: 232,
    h: 36,
  },
  {
    id: "scoping",
    name: "scoping",
    what: "Gate",
    icon: "gate",
    hue: "gate",
    drawn: "pill",
    x: 164,
    y: 188,
    w: 184,
    h: 28,
  },
  {
    id: "implement",
    name: "implement",
    what: "Stage",
    icon: "implement",
    hue: "implement",
    counted: true,
    count: "9 tasks",
    mark: "run",
    markWords: "2 tasks here",
    x: 140,
    y: 244,
    w: 232,
    h: 36,
  },
  {
    id: "end",
    name: "End",
    what: "End",
    icon: "end",
    hue: "ok",
    x: 172,
    y: 308,
    w: 168,
    h: 36,
  },
];

const CARD: DiagramCard = {
  id: "work",
  name: "work",
  what: "Scope",
  note: "· 3 nested stages",
  foot: "Orchestrated by task-worker",
  active: false,
  x: 16,
  y: 88,
  w: 480,
  h: 282,
};

const LINES: readonly DiagramLine[] = [
  {
    id: "a",
    name: "start → work",
    points: [
      { x: 256, y: 60 },
      { x: 256, y: 88 },
    ],
  },
  {
    id: "b",
    name: "start → triage",
    points: [
      { x: 256, y: 88 },
      { x: 256, y: 124 },
    ],
  },
  {
    id: "c",
    name: "triage opens its gate scoping",
    fixed: true,
    points: [
      { x: 256, y: 160 },
      { x: 256, y: 188 },
    ],
  },
  {
    id: "d",
    name: "triage → implement",
    points: [
      { x: 256, y: 216 },
      { x: 256, y: 244 },
    ],
  },
  {
    id: "e",
    name: "implement → triage",
    points: [
      { x: 372, y: 262 },
      { x: 398, y: 262 },
      { x: 398, y: 142 },
      { x: 372, y: 142 },
    ],
  },
];

function Drawn(props: {
  readonly chosen?: string;
  readonly nodes?: readonly DiagramNode[];
  readonly card?: DiagramCard;
  readonly lines?: readonly DiagramLine[];
}) {
  const [chosen, setChosen] = useHeld(props.chosen);
  return (
    <div className="bench-stage" data-size="large">
      <Diagram
        label="A made-up blueprint"
        width={512}
        height={386}
        cards={[props.card ?? CARD]}
        nodes={props.nodes ?? NODES}
        lines={props.lines ?? LINES}
        selected={chosen}
        onSelect={setChosen}
      />
    </div>
  );
}

/** The boxes on the way of the transition that the state chooses. */
const WAY = new Set(["triage", "scoping", "implement"]);
const WAY_LINES = new Set(["c", "d"]);

/** The checkpoints of the state that has some: one, several, and one whose name is cut. */
const AT = new Map([
  ["triage", [UNBROKEN]],
  ["scoping", ["scoped"]],
  ["implement", ["ready-for-review", "checked"]],
]);

const DIAGRAM_STATES: readonly BenchState[] = [
  ...touched("drawing", () => <Drawn />),
  { name: "a stage chosen", draw: () => <Drawn chosen="triage" /> },
  { name: "a transition chosen", draw: () => <Drawn chosen="e" /> },
  {
    name: "a scope chosen",
    draw: () => <Drawn chosen="work" card={{ ...CARD, active: true }} />,
  },
  {
    name: "the way of a transition, the rest fainter",
    draw: () => (
      <Drawn
        chosen="d"
        nodes={NODES.map((node) => ({
          ...node,
          faded: !WAY.has(node.id),
        }))}
        lines={LINES.map((line) => ({
          ...line,
          lit: WAY_LINES.has(line.id),
          faded: !WAY_LINES.has(line.id),
        }))}
        card={{ ...CARD, active: true }}
      />
    ),
  },
  {
    name: "counts not known yet",
    draw: () => (
      <Drawn
        nodes={NODES.map((node) => ({
          ...node,
          count: undefined,
          mark: undefined,
        }))}
      />
    ),
  },
  {
    name: "checkpoints at a gate, at a stage and at a scope",
    draw: () => (
      <Drawn
        nodes={NODES.map((node) => ({
          ...node,
          checkpoints: AT.get(node.id),
        }))}
        card={{ ...CARD, checkpoints: ["change-made"] }}
      />
    ),
  },
  {
    name: "long text",
    draw: () => (
      <Drawn
        nodes={NODES.map((node) => ({
          ...node,
          name: UNBROKEN,
          count: node.counted === true ? "12.3k tasks" : undefined,
        }))}
        card={{ ...CARD, name: UNBROKEN, foot: `Orchestrated by ${UNBROKEN}` }}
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
