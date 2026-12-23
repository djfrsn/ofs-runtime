import { type BenchState, useHeld } from "../workbench/bench.tsx";
import { RecordList, type RecordRow } from "./record-list.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T10:42:00.000Z";

const ROWS: readonly RecordRow[] = [
  {
    id: "1",
    icon: "improvement",
    title: "Tell the implementer to run the tests before it finishes",
    line: "3 signals in 3 tasks · check failed: tests",
    state: { state: "warn", word: "Waiting on you" },
    where: { icon: "branch", text: "Branch ofs/improve-p-1a2b3c4d-1" },
    at: "2026-01-15T10:30:00.000Z",
  },
  {
    id: "2",
    icon: "improvement",
    title: "Ask for changes once, with every finding in one answer",
    line: "5 signals in 4 tasks · visit limit reached",
    state: { state: "merge", word: "Merged" },
    where: { icon: "branch", text: "Branch ofs/improve-p-5e6f7a8b-1" },
    at: "2026-01-14T07:42:00.000Z",
  },
  {
    id: "3",
    icon: "pattern",
    title: "permission denied: git push",
    line: "2 signals in 2 tasks",
    state: { state: "none", word: "Under the threshold" },
    at: null,
  },
];

function Records(props: {
  readonly rows: readonly RecordRow[];
  readonly open?: string;
  readonly surface: string;
}) {
  const [open, setOpen] = useHeld(props.open);
  return (
    <RecordList
      label={`Records on ${props.surface}`}
      rows={props.rows}
      now={NOW}
      empty="Nothing to review"
      open={open}
      onOpen={setOpen}
      body={(id) => `The record of row ${id}, as its file holds it.`}
    />
  );
}

const listOf =
  (rows: readonly RecordRow[], open?: string) => (surface: string) => (
    <Records rows={rows} surface={surface} {...(open && { open })} />
  );

const long = ROWS.map((row) => ({
  ...row,
  title: UNBROKEN,
  line: LONG,
  state: { state: "warn", word: LONG } as const,
  where: { icon: "branch", text: UNBROKEN } as const,
}));

export const RECORD_LIST_STATES: readonly BenchState[] = [
  { name: "Rest", draw: listOf(ROWS) },
  { name: "Hover", force: "hover", draw: listOf(ROWS) },
  { name: "Focus", force: "focus", draw: listOf(ROWS) },
  { name: "Pressed", force: "pressed", draw: listOf(ROWS) },
  { name: "One open", draw: listOf(ROWS, "1") },
  { name: "Empty", draw: listOf([]) },
  { name: "Long text", draw: listOf(long) },
];
