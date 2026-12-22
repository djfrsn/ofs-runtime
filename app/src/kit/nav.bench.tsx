import { type BenchState, touched } from "../workbench/bench.tsx";
import { Icon } from "./icon.tsx";
import { NavButton, NavLink } from "./nav.tsx";
import { CountPill } from "./pill.tsx";
import { LONG } from "./samples.ts";

const count = (value: number) => (
  <CountPill count={value} label="open gates" most={99} />
);

const inbox = { icon: "inbox", label: "Inbox", href: "/inbox" } as const;

export const NAV_STATES: readonly BenchState[] = [
  ...touched("row", () => <NavLink {...inbox} end={count(3)} />),
  {
    name: "row, where the reader is",
    draw: () => <NavLink {...inbox} current end={count(3)} />,
  },
  {
    name: "row, count of 0",
    draw: () => <NavLink {...inbox} end={count(0)} />,
  },
  {
    name: "row, count over 99",
    draw: () => <NavLink {...inbox} end={count(140)} />,
  },
  {
    name: "row, with nowhere to go",
    draw: () => <NavLink {...inbox} href={undefined} />,
  },
  ...touched("button", () => (
    <NavButton
      icon="factory"
      label="storefront"
      detail="3 factories"
      end={<Icon name="switch" />}
    />
  )),
  {
    name: "long text",
    draw: () => (
      <NavButton icon="factory" label={LONG} detail={LONG} end={count(140)} />
    ),
  },
];
