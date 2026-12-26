import type { BenchSection } from "../workbench/bench.tsx";
import { Button, ButtonLink } from "./button.tsx";
import { Section } from "./card.tsx";
import { Switch } from "./choice.tsx";
import { LoopList, type LoopRow } from "./loop-list.tsx";
import { CountPill } from "./pill.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const row = (title: string, on: boolean, more: Partial<LoopRow> = {}) => ({
  id: title,
  title,
  to: "/storefront/automations/a-loop",
  watches: "Required checks on main",
  starts: "Fix task",
  last: { text: "4m ago" },
  next: on
    ? { text: "In 1m" }
    : ({ text: "Off", tone: "quiet" } satisfies LoopRow["next"]),
  run: <Button size="small">Run now</Button>,
  toggle: (
    <Switch
      bare
      label={on ? "On" : "Off"}
      aria-label={`${on ? "On" : "Off"}: ${title}`}
      checked={on}
      onChange={() => undefined}
    />
  ),
  ...more,
});

const ROWS: readonly LoopRow[] = [
  row("Self-healing", true, {
    started: {
      text: "Mend the date test",
      to: "/storefront/tasks/t-k3m9qa",
      ago: "2h ago",
    },
  }),
  row("Failed grades", false, {
    watches: "Tasks the scorer quality failed",
    needs: { text: "Needs a validated scorer", detail: "2 of 20 labels" },
    starts: "Proposal",
    last: { text: "Never" },
  }),
  row("Slow tests", true, {
    watches: "npm run test:slowest",
    mono: true,
    last: { text: "Failed 6h ago", tone: "fail", detail: "exit 1" },
    next: { text: "No runner", tone: "warn" },
  }),
];

/** The card the rows stand in; its name is told apart by the state and the surface. */
const card = (state: string, rows: readonly LoopRow[]) => (surface: string) => (
  <Section
    title="Loops"
    name={`Loops: ${state}, on the ${surface}`}
    look="rows"
    beside={<CountPill count={rows.length} label="loops" />}
    action={
      <ButtonLink
        size="small"
        to={{ kind: "inside", path: "/storefront/improvement/new" }}
        text="New loop"
      />
    }
  >
    <LoopList
      label={`${state}, on the ${surface}`}
      rows={rows}
      empty="This factory has no loop yet"
    />
  </Section>
);

const {
  to: _to,
  run: _run,
  ...PLAIN
} = row("Complaints", true, {
  watches: "What slowed the agents down",
  starts: "Nothing",
  last: { text: "–" },
  next: { text: "Each stage" },
});

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "loop-list",
    title: "The loops of a factory",
    states: [
      { name: "On, off, waiting and failing", draw: card("each", ROWS) },
      { name: "Hover", force: "hover", draw: card("hover", ROWS.slice(0, 1)) },
      { name: "Focus", force: "focus", draw: card("focus", ROWS.slice(0, 1)) },
      { name: "A row without a page", draw: card("no page", [PLAIN]) },
      { name: "Empty", draw: card("empty", []) },
      {
        name: "Long text",
        draw: card("long", [
          row(LONG, true, {
            watches: `${LONG} ${UNBROKEN}`,
            started: { text: LONG, to: "/storefront/tasks/t-1", ago: "3d ago" },
          }),
        ]),
      },
    ],
  },
];
