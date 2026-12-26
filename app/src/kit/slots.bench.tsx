import type { BenchSection } from "../workbench/bench.tsx";
import { UNBROKEN } from "./samples.ts";
import { SlotStepper } from "./slot-stepper.tsx";
import { type SlotCell, SlotsBar, type SlotsPart } from "./slots-bar.tsx";
import { SlotsTable } from "./slots-table.tsx";

const ignored = () => {};
const LINES = { onMove: ignored, onDrop: ignored, onLeave: ignored };
const TO_MAIN: SlotCell = { lentTo: "Main" };

const part = (
  name: string,
  share: string,
  cells: readonly SlotCell[],
): SlotsPart => ({ id: name, name, share, cells });

const MAIN = part("Main", "50%", ["used", "used", "used", "used"]);
const FIXES = part("Small fixes", "25%", ["used", TO_MAIN]);
const HELP = part("Help", "25%", ["used", "free"]);
const LANES = [MAIN, FIXES, HELP];
const many = (count: number) => Array<SlotCell>(count).fill("used");
/** Under a phone's width each of these is narrower than what a line's hit area lies over. */
const NARROW = [
  part("Main", "50%", many(12)),
  part("Small fixes", "25%", [TO_MAIN, ...many(5)]),
  part("Help", "25%", many(6)),
];
const KEPT: readonly SlotsPart[] = [
  { id: "benchmarks", name: "Benchmarks", cells: ["free"] },
  {
    id: "automations",
    name: "Automations and loops",
    short: "Automations",
    cells: ["used", TO_MAIN],
  },
];

const line = (force: "hover" | "focus") => ({
  force,
  draw: () => <SlotsBar lanes={LANES} kept={[]} lines={LINES} />,
});

const rows = [
  { id: "a", name: "storefront", running: 8, slots: 8, least: 1 },
  { id: "b", name: "docs-site", running: 0, slots: 1, least: 1 },
  {
    id: "c",
    name: "release-train",
    note: "Shares Parallel tasks",
    running: 2,
    slots: 2,
    least: 1,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "slots-bar",
    title: "Slots bar",
    states: [
      {
        name: "In use, free and lent",
        draw: () => <SlotsBar lanes={LANES} kept={[]} lines={LINES} />,
      },
      {
        name: "Slots kept for other work",
        draw: () => <SlotsBar lanes={LANES} kept={KEPT} lines={LINES} />,
      },
      {
        name: "A lane without slots",
        draw: () => (
          <SlotsBar
            lanes={[MAIN, part("Small fixes", "0%", []), HELP]}
            kept={[]}
            lines={LINES}
          />
        ),
      },
      {
        name: "Without lanes",
        draw: () => (
          <SlotsBar
            lanes={[part("Tasks", "100%", ["used", "used", "free"])]}
            kept={[]}
          />
        ),
      },
      {
        name: "Its lines cannot be moved",
        draw: () => <SlotsBar lanes={LANES} kept={KEPT} />,
      },
      {
        name: "Many slots, a lent one beside a line",
        draw: () => <SlotsBar lanes={NARROW} kept={[]} lines={LINES} />,
      },
      { name: "Hover", ...line("hover") },
      { name: "Focus", ...line("focus") },
      {
        name: "Long text",
        draw: () => (
          <SlotsBar
            lanes={[
              part(UNBROKEN, "50%", ["used"]),
              part("Help", "50%", ["free"]),
            ]}
            kept={[]}
            lines={LINES}
          />
        ),
      },
    ],
  },
  {
    id: "slot-stepper",
    title: "Slot stepper",
    states: [
      {
        name: "A number",
        draw: () => (
          <SlotStepper
            of="in this factory"
            value={8}
            least={1}
            onChange={ignored}
          />
        ),
      },
      {
        name: "In words",
        draw: () => (
          <SlotStepper
            look="words"
            of="for Main"
            value={4}
            least={0}
            most={8}
            onChange={ignored}
          />
        ),
      },
      {
        name: "Spare only, no fewer",
        draw: () => (
          <SlotStepper
            look="words"
            of="for Main"
            value={0}
            least={0}
            most={8}
            onChange={ignored}
          />
        ),
      },
      {
        name: "Hover",
        force: "hover",
        draw: () => (
          <SlotStepper
            of="in this factory"
            value={8}
            least={1}
            onChange={ignored}
          />
        ),
      },
      {
        name: "Focus",
        force: "focus",
        draw: () => (
          <SlotStepper
            of="in this factory"
            value={8}
            least={1}
            onChange={ignored}
          />
        ),
      },
      {
        name: "Off",
        draw: () => (
          <SlotStepper
            of="in this factory"
            value={8}
            least={1}
            off="Only a person sets how many tasks run at once"
            onChange={ignored}
          />
        ),
      },
    ],
  },
  {
    id: "slots-table",
    title: "Slots table",
    states: [
      {
        name: "Three factories",
        draw: () => (
          <SlotsTable
            rows={rows}
            total={{ running: 10, slots: 11 }}
            onChange={ignored}
          />
        ),
      },
      {
        name: "One that cannot be read",
        draw: () => (
          <SlotsTable
            rows={rows.slice(0, 2)}
            unreadable={[{ id: "d", name: "archive" }]}
            total={{ running: 8, slots: 9 }}
            onChange={ignored}
          />
        ),
      },
      {
        name: "Long text",
        draw: () => (
          <SlotsTable
            rows={[
              { id: "a", name: UNBROKEN, running: 1200, slots: 1400, least: 1 },
            ]}
            total={{ running: 1200, slots: 1400 }}
            onChange={ignored}
          />
        ),
      },
    ],
  },
];
