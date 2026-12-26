import {
  type BenchState,
  touched,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { NavButton, NavLink, NavOff } from "./nav.tsx";
import { CountPill } from "./pill.tsx";
import { LONG } from "./samples.ts";

const count = (value: number) => (
  <CountPill count={value} label="tasks wait for you" most={99} />
);

const tasks = { icon: "tasks", label: "Tasks", href: "/tasks" } as const;

/** In the width a sidebar has as a rail. */
const inRail = (value: number, current = false) => (
  <div className="bench-rail">
    <NavLink
      {...tasks}
      rail
      current={current}
      waiting={
        value > 0
          ? { count: String(value), words: `${value} wait for you` }
          : undefined
      }
      tip={`Tasks, ${value} wait for you`}
    />
  </div>
);

const NAV_STATES: readonly BenchState[] = [
  ...touched("row", () => <NavLink {...tasks} end={count(3)} />),
  {
    name: "row, where the reader is",
    draw: () => <NavLink {...tasks} current end={count(3)} />,
  },
  {
    name: "row, count over 99",
    draw: () => <NavLink {...tasks} end={count(140)} />,
  },
  {
    name: "row, not built",
    draw: () => <NavOff icon="workers" label="Workers" why="Not built yet" />,
  },
  { name: "rail, something waits", draw: () => inRail(3) },
  { name: "rail, nothing waits", draw: () => inRail(0) },
  {
    name: "rail, something waits where the reader is",
    draw: () => inRail(3, true),
  },
  ...touched("button", () => (
    <NavButton icon="sidebar" label="Expand the sidebar" />
  )),
  {
    name: "long text",
    draw: () => <NavLink {...tasks} label={LONG} end={count(140)} />,
  },
  {
    name: "long text, with a button of its own beside it",
    draw: () => (
      <NavLink
        {...tasks}
        label={LONG}
        current
        beside={
          <>
            <Button size="small">Open</Button>
            {count(3)}
          </>
        }
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "nav",
    title: "Nav row",
    order: 130,
    states: NAV_STATES,
    on: ["sidebar"],
  },
];
