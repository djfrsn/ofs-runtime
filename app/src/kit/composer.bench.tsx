import {
  type BenchState,
  touched,
  type BenchSection,
} from "../workbench/bench.tsx";
import {
  Composer,
  RequestMark,
  RequestPick,
  RequestSend,
  RequestTool,
  Suggestion,
  Suggestions,
} from "./composer.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const nothing = () => {};

const tools = (off: boolean) => (
  <>
    <RequestTool label="Attach a file" mark="add" />
    <RequestTool label="Templates" mark={{ letter: "T" }} off={off} />
    <RequestPick label="Repository" text="example-org/storefront" off={off} />
  </>
);

const box = (
  other: {
    readonly value?: string;
    readonly marks?: readonly string[];
    readonly off?: boolean;
    readonly keep?: string;
  } = {},
) => {
  const { value = "", marks = [], off = false, keep } = other;
  return (
    <Composer
      label="Request"
      placeholder="Describe your idea"
      defaultValue={value}
      keep={keep}
      marks={
        marks.length > 0 &&
        marks.map((text) => (
          <RequestMark
            key={text}
            text={text}
            removeLabel={`Remove ${text}`}
            onRemove={nothing}
          />
        ))
      }
      tools={tools(off)}
      send={<RequestSend label="Start task" off={off} />}
    />
  );
};

const COMPOSER_STATES: readonly BenchState[] = [
  ...touched("box", () => box({ value: "Add a gift message to the order" })),
  { name: "box, empty", draw: () => box() },
  {
    name: "box, keeps its draft",
    draw: (surface) => box({ keep: `workbench:box:${surface}` }),
  },
  {
    name: "box, with what is not built drawn off",
    draw: () => box({ off: true }),
  },
  {
    name: "box, with files",
    draw: () =>
      box({
        value: "Build the gift message field",
        marks: ["docs/design.html", "notes.md"],
      }),
  },
  {
    name: "box, long text",
    draw: () =>
      box({
        value: `${LONG}\n${LONG}\n${LONG}\n${LONG}`,
        marks: [UNBROKEN, LONG],
      }),
  },
  {
    name: "pick, not known",
    draw: () => <RequestPick label="Repository" text={undefined} off />,
  },
  ...touched("suggestions", () => (
    <Suggestions label="Templates">
      <Suggestion text="Fix a bug" />
      <Suggestion text="Add a setting" pressed />
      <Suggestion text="Write docs" />
    </Suggestions>
  )),
  {
    name: "suggestions, off",
    draw: () => (
      <Suggestions label="Templates">
        <Suggestion text="Fix a bug" off />
        <Suggestion text="Add a setting" off />
        <Suggestion text={LONG} off />
      </Suggestions>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "composer", title: "Composer", order: 400, states: COMPOSER_STATES },
];
