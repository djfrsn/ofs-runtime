import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { Heading, type HeadingLook, Hint, Text } from "./text.tsx";

const LOOKS: readonly HeadingLook[] = [
  "display",
  "page",
  "section",
  "group",
  "card",
  "overline",
];

const HEADING_STATES: readonly BenchState[] = [
  ...LOOKS.map((look) => ({
    name: `Look ${look}`,
    draw: () => <Heading level={4} look={look} text="What needs you" />,
  })),
  {
    name: "Long text",
    draw: () => <Heading level={4} text={`${LONG} ${UNBROKEN}`} />,
  },
  { name: "No text", draw: () => <Heading level={4} text="" /> },
];

const TEXT_STATES: readonly BenchState[] = [
  {
    name: "Plain",
    draw: () => <Text text={"Two checks ran.\nBoth passed."} />,
  },
  {
    name: "Figures",
    draw: () => <Text figures text={"111 completed\n888 completed"} />,
  },
  {
    name: "Lead",
    draw: () => <Text look="lead" text="Every factory on this machine." />,
  },
  {
    name: "Note",
    draw: () => <Text look="note" text="across every factory" />,
  },
  {
    name: "Code",
    draw: () => <Text kind="code" text="ofs answer t-4f2 --approve" />,
  },
  {
    name: "Hint",
    draw: () => <Hint text="Lower bounds: some turns report no cost" />,
  },
  { name: "Long text", draw: () => <Text text={`${LONG} ${UNBROKEN}`} /> },
  {
    name: "Long code",
    draw: () => <Text kind="code" text={`ofs run ${UNBROKEN}`} />,
  },
  { name: "No text", draw: () => <Text text="" /> },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "heading", title: "Heading", order: 230, states: HEADING_STATES },
  { id: "text", title: "Text", order: 240, states: TEXT_STATES },
];
