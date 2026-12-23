import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import {
  type Gap,
  Grid,
  Item,
  Row,
  type Size,
  Split,
  Stack,
} from "./layout.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const GAPS: readonly Gap[] = ["none", "small", "snug", "medium", "large"];
const SIZES: readonly Size[] = ["small", "medium", "large", "fill"];

const Tile = (props: { readonly text: string }) => (
  <div className="bench-tile">{props.text}</div>
);

const three = ["One", "Two", "Three"].map((text) => (
  <Tile key={text} text={text} />
));

const gaps = (Box: typeof Stack): BenchState[] =>
  GAPS.map((gap) => ({
    name: `Gap ${gap}`,
    draw: () => <Box gap={gap}>{three}</Box>,
  }));

const STACK_STATES: readonly BenchState[] = [
  ...gaps(Stack),
  {
    name: "Long text",
    draw: () => (
      <Stack>
        <Tile text={LONG} />
        <Tile text={UNBROKEN} />
      </Stack>
    ),
  },
  { name: "Empty", draw: () => <Stack /> },
];

const ROW_STATES: readonly BenchState[] = [
  ...gaps(Row),
  { name: "Apart", draw: () => <Row apart>{three.slice(0, 2)}</Row> },
  {
    name: "Sizes",
    draw: () => (
      <Row>
        {SIZES.map((size) => (
          <Item key={size} size={size}>
            <Tile text={size} />
          </Item>
        ))}
      </Row>
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <Row>
        <Item size="small">
          <Tile text={UNBROKEN} />
        </Item>
        <Item size="fill">
          <Tile text={LONG} />
        </Item>
      </Row>
    ),
  },
  { name: "Empty", draw: () => <Row /> },
];

/** The last spans more columns than there are, and takes them all. */
const SPANS = [1, 2, 1, 3, 1, 9].map((span, place) => ({ id: place, span }));

const GRID_STATES: readonly BenchState[] = [
  {
    name: "Column spans",
    draw: () => (
      <Grid columns={4}>
        {SPANS.map(({ id, span }) => (
          <Item key={id} span={span}>
            <Tile text={`Spans ${span}`} />
          </Item>
        ))}
      </Grid>
    ),
  },
  ...GAPS.map((gap) => ({
    name: `Gap ${gap}`,
    draw: () => (
      <Grid columns={3} gap={gap}>
        {three}
      </Grid>
    ),
  })),
  {
    name: "Long text",
    draw: () => (
      <Grid columns={2}>
        <Tile text={LONG} />
        <Tile text={UNBROKEN} />
      </Grid>
    ),
  },
  { name: "Empty", draw: () => <Grid columns={2} /> },
];

const panes = (first: string, second: string) =>
  [
    <Tile key="first" text={first} />,
    <Tile key="second" text={second} />,
  ] as const;

const SPLIT_STATES: readonly BenchState[] = [
  ...SIZES.map((first) => ({
    name: `First ${first}`,
    draw: () => <Split first={first} panes={panes(first, "The rest")} />,
  })),
  {
    name: "Long text",
    draw: () => <Split first="small" panes={panes(UNBROKEN, LONG)} />,
  },
  { name: "Empty", draw: () => <Split panes={[null, null]} /> },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "stack", title: "Stack", order: 190, states: STACK_STATES },
  { id: "row", title: "Row", order: 200, states: ROW_STATES },
  { id: "grid", title: "Grid", order: 210, states: GRID_STATES },
  { id: "split", title: "Split", order: 220, states: SPLIT_STATES },
];
