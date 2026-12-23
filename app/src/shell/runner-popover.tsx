/**
 * What the top bar's runner shows when pressed, as the design's **Local runner**: its state, which
 * process it is, what waits for it, how many tasks run at once, where its data is, and the button
 * that starts or stops it. What the runtime does not record is said to be missing, not made up.
 */
import { useQuery } from "@tanstack/react-query";
import type { OverviewData } from "../data/reads.ts";
import { runnerQuery } from "../data/runner.ts";
import { Row } from "../kit/layout.tsx";
import { Link } from "../kit/link.tsx";
import { StatusPill } from "../kit/pill.tsx";
import { Text } from "../kit/text.tsx";
import { pageAddress, readAddress } from "./address.ts";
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

export function RunnerPopoverBody({ data }: { readonly data: OverviewData }) {
  const { ask } = useServices();
  const runner = useQuery(runnerQuery(ask)).data;
  const settings = useSettingsAddress(data);
  const { runtimeAlive: alive, slotsUsed, limit } = data.machine;
  const waiting = data.gates.length;
  const rows: [label: string, value: string, code?: true][] = [
    ["Process", runner?.alive === true ? processWords(runner) : "", true],
    // The runtime records no last activity of a runner: the row says that it is missing.
    ["Last activity", ""],
    [
      "Queue",
      [
        `${slotsUsed} running`,
        ...(data.queued === undefined ? [] : [`${data.queued} queued`]),
        `${waiting} waiting on you`,
      ].join(" · "),
    ],
    ["Parallel tasks", String(limit)],
    // Never its folder: no answer of the server has it.
    ["Data", "The runtime's home"],
  ];
  return (
    <div className="shell-runner-detail">
      <StatusPill
        state={alive ? "ok" : "warn"}
        word={alive ? "Online" : "Offline"}
        mark="dot"
      />
      <dl className="shell-runner-rows">
        {rows.map(([label, value, code]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd data-code={code} title={value === "" ? "Not recorded" : value}>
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
