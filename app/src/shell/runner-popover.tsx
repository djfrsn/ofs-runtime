/**
 * What the top bar's runner shows when pressed, as the design's **Local runner**: its state, which
 * process it is, when a task it runs last did something, what waits for it, how many tasks run at
 * once, the folder its data is in, and the button that starts or stops it. What the runtime does not
 * record is said to be missing, not made up.
 */
import { useQuery } from "@tanstack/react-query";
import type { OverviewData } from "../data/reads.ts";
import { type RunnerData, runnerQuery } from "../data/runner.ts";
import { agoText, timeText } from "../kit/format.ts";
import { Row } from "../kit/layout.tsx";
import { Link } from "../kit/link.tsx";
import { StatusPill } from "../kit/pill.tsx";
import { Text } from "../kit/text.tsx";
import { pageAddress, readAddress } from "./address.ts";
import { workOf } from "./groups.ts";
import { processWords, StartRunner, StopRunner } from "./runner-acts.tsx";
import { useServices } from "./services.ts";

/** The settings of the factory the reader is in, else of the first there is. */
function useSettingsAddress(data: OverviewData): string | undefined {
  const { addresses } = useServices();
  const place = readAddress(addresses.current());
  const viewed = "factory" in place ? place.factory : undefined;
  const factory =
    data.factories.find(({ id }) => id === viewed) ?? data.factories[0];
  return factory && pageAddress(factory.id, "settings");
}

interface Fact {
  readonly label: string;
  /** Empty for what is not recorded. */
  readonly value: string;
  /** What the pointer is told, where that is more than the value. */
  readonly title?: string;
  readonly code?: true;
}

/** When a task the runner works on last did something; no row where there is no such time. */
function activityOf(runner: RunnerData | null | undefined): Fact[] {
  if (runner?.lastActivity === undefined) return [];
  const { lastActivity: at, now } = runner;
  const ago = agoText(at, now);
  return [
    {
      label: "Last activity",
      value: /^\d+[a-z]$/.test(ago) ? `${ago} ago` : ago,
      title: timeText(at),
    },
  ];
}

/** `2 steps left`, of a runner that another one took over from. */
export const stepsLeft = (steps: number) =>
  `${steps} ${steps === 1 ? "step" : "steps"} left`;

/** What a runner that another one took over from still has to end; no row while none does. */
const handingOverOf = (steps: number | undefined): Fact[] =>
  steps === undefined
    ? []
    : [
        {
          label: "Handing over",
          value: stepsLeft(steps),
          title:
            "The runner before this one ends the steps it has, starts no other, and exits.",
        },
      ];

export function RunnerPopoverBody({ data }: { readonly data: OverviewData }) {
  const { ask } = useServices();
  const runner = useQuery(runnerQuery(ask)).data;
  const settings = useSettingsAddress(data);
  const { runtimeAlive: alive, limit, handingOver } = data.machine;
  const work = workOf(data);
  const rows: readonly Fact[] = [
    {
      label: "Process",
      value: runner?.alive === true ? processWords(runner) : "",
      code: true,
    },
    ...handingOverOf(handingOver),
    ...activityOf(runner),
    {
      label: "Queue",
      value: [
        `${work.running} running`,
        ...(work.waiting === 0 ? [] : [`${work.waiting} waiting`]),
        ...(data.queued === undefined ? [] : [`${data.queued} queued`]),
        `${work.onYou} waiting on you`,
      ].join(" · "),
    },
    { label: "Parallel tasks", value: String(limit) },
    // The folder's name alone: no answer of the server says where it is.
    { label: "Data", value: runner?.home ?? "", code: true },
  ];
  return (
    <div className="shell-runner-detail">
      <StatusPill
        state={alive ? "ok" : "warn"}
        word={alive ? "Online" : "Offline"}
        mark="dot"
      />
      <dl className="shell-runner-rows">
        {rows.map(({ label, value, title = value, code }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd data-code={code} title={value === "" ? "Not recorded" : title}>
              {value === "" ? "–" : value}
            </dd>
          </div>
        ))}
      </dl>
      {!alive && (
        <Text
          look="note"
          text="No runner is alive: queued tasks wait until you start one."
        />
      )}
      <Row apart gap="small">
        {alive ? (
          <StopRunner size="small" />
        ) : (
          <StartRunner size="small" look="secondary" />
        )}
        {settings !== undefined && (
          <Link text="Open settings" to={{ kind: "inside", path: settings }} />
        )}
      </Row>
    </div>
  );
}
