/**
 * Every `*.view.json` of `fixtures/`, by its file name: whole and as its summary, with its data and in
 * each of the five states, or as its refusal. A file that is added there is drawn here.
 */
import { checkView } from "../../../src/app/view.ts";
import { Stack } from "../kit/layout.tsx";
import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { View, ViewRefused, type ViewState, ViewSummary } from "./view.tsx";

const FILES = import.meta.glob<unknown>("./fixtures/*.view.json", {
  eager: true,
  import: "default",
});

const STATES: readonly ViewState[] = [
  { kind: "ready" },
  { kind: "loading" },
  { kind: "empty" },
  { kind: "stale", lastGood: new Date("2026-12-22T14:05:00Z") },
  { kind: "unavailable" },
  { kind: "error", message: "The data of this view could not be read." },
];

/** The states of one file. Its own heading is under that of the surface, which is of level 3. */
function statesOf(file: string, given: unknown): BenchState[] {
  const checked = checkView(given);
  if (!checked.ok) {
    const { problems } = checked;
    return [
      {
        name: file,
        draw: () => <ViewRefused name={file} problems={problems} />,
      },
    ];
  }
  const { view } = checked;
  return STATES.map((state) => ({
    name: `${file}, ${state.kind}`,
    draw: () => (
      <Stack gap="large">
        <ViewSummary view={view} state={state} />
        <View view={view} state={state} level={4} within={state.kind} />
      </Stack>
    ),
  }));
}

const VIEW_STATES: readonly BenchState[] = Object.entries(FILES).flatMap(
  ([path, given]) => statesOf(path.slice(path.lastIndexOf("/") + 1), given),
);

export const SECTIONS: readonly BenchSection[] = [
  // Not a component: views as data, each drawn from its file.
  {
    id: "views",
    title: "Views",
    order: 410,
    states: VIEW_STATES,
    on: ["window"],
  },
];
