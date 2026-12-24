import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  DeclaredField,
  DeclaredIn,
  DeclaredNotice,
  DeclaredOptions,
  DeclaredPreview,
  DeclaredScript,
  DeclaredSegments,
} from "./declared.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { Setting } from "./settings.tsx";

const WAYS = [
  {
    value: "queue",
    label: "Merge queue",
    detail: "The forge checks it again and merges.",
  },
  {
    value: "direct",
    label: "The factory's own check",
    detail: "The factory runs the check itself and pushes.",
  },
];

const SEGMENTS = [
  { value: "off", label: "Off" },
  { value: "wait", label: "Wait for both" },
];

const STATES: readonly BenchState[] = [
  {
    name: "Set, side by side",
    draw: (surface) => (
      <>
        <DeclaredOptions
          legend={`How a change lands, ${surface}`}
          set
          chosen="queue"
          options={WAYS}
        />
        <Setting label="Check on other systems">
          <DeclaredSegments
            legend={`Other systems, ${surface}`}
            set
            chosen="wait"
            options={SEGMENTS}
          />
        </Setting>
        <Setting label="Tag">
          <DeclaredField label={`Tag, ${surface}`} set value="shop-task" />
        </Setting>
      </>
    ),
  },
  {
    name: "Set, each across, with a script",
    draw: (surface) => (
      <DeclaredOptions
        legend={`When main turns red, ${surface}`}
        set
        across
        chosen="custom"
        options={[
          {
            value: "ask",
            label: "Ask me",
            aside: "default",
            detail: "It waits in your Inbox.",
          },
          {
            value: "custom",
            label: "Custom",
            detail: "Your team's own script decides what happens.",
            more: <DeclaredScript script="land/on-red-main.mjs" />,
          },
        ]}
      />
    ),
  },
  {
    name: "Not set",
    draw: (surface) => (
      <>
        <DeclaredOptions
          legend={`How a change lands, not set, ${surface}`}
          set={false}
          chosen={undefined}
          options={WAYS}
        />
        <Setting label="Check on other systems">
          <DeclaredSegments
            legend={`Other systems, not set, ${surface}`}
            set={false}
            chosen={undefined}
            options={SEGMENTS}
          />
        </Setting>
      </>
    ),
  },
  {
    name: "Focus",
    force: "focus",
    draw: (surface) => (
      <>
        <DeclaredOptions
          legend={`How a change lands, focus, ${surface}`}
          set
          chosen="direct"
          options={WAYS}
        />
        <Setting label="Tag">
          <DeclaredField
            label={`Tag, focus, ${surface}`}
            set
            value="shop-task"
          />
        </Setting>
      </>
    ),
  },
  {
    name: "Where it is set, and what follows",
    draw: (surface) => (
      <>
        <DeclaredIn line={42} about={`the way of landing, ${surface},`} />
        <DeclaredIn line={undefined} about={`the tag, ${surface},`} />
        <DeclaredNotice>
          The fix task waits for a free slot like any other task.
        </DeclaredNotice>
        <DeclaredNotice tone="warn">
          No other system checks a change before it is pushed to main.
        </DeclaredNotice>
      </>
    ),
  },
  {
    name: "How it reads",
    draw: () => (
      <DeclaredPreview
        title="How it reads on a commit"
        text="Keep the cart when a session ends"
        last="shop-task: t-k3m9qa"
      />
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <>
        <DeclaredOptions
          legend={`${UNBROKEN}, ${surface}`}
          set
          chosen="one"
          options={[
            {
              value: "one",
              label: UNBROKEN,
              aside: "default",
              detail: LONG,
              more: <DeclaredScript script={UNBROKEN} />,
            },
            { value: "two", label: LONG, detail: UNBROKEN },
          ]}
        />
        <Setting label={LONG}>
          <DeclaredField label={`Long, ${surface}`} set value={UNBROKEN} />
        </Setting>
        <DeclaredNotice>{UNBROKEN}</DeclaredNotice>
        <DeclaredPreview title={LONG} text={UNBROKEN} last={UNBROKEN} />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "declared", title: "Set in a file", states: STATES },
];
