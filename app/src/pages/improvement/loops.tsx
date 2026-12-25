/**
 * The loops of the factory: each automation whose file says `x-ofs.loop: self-improvement`, with
 * what it watches and starts, its last and next run, Run now and its switch, and after them the
 * agents' complaints. A row opens the automation's page. It reads what the Automations page reads.
 */
import { useQuery } from "@tanstack/react-query";
import { Section } from "../../kit/card.tsx";
import { Content } from "../../kit/data-state.tsx";
import { LoopList, type LoopRow } from "../../kit/loop-list.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { useServices } from "../../shell/services.ts";
import {
  type AutomationData,
  automationsQuery,
  type ListData,
} from "../automations/reads.ts";
import { RunNow } from "../automations/run-now.tsx";
import { AutomationSwitch, ComplaintsSwitch } from "../automations/switch.tsx";
import { nameOf } from "../automations/words.ts";
import { NewLoopLink } from "./loop-link.tsx";
import { complaintsRow, isLoop, loopRow } from "./loop-words.ts";

const automationRow = (
  factory: string,
  automation: AutomationData,
  read: Pick<ListData, "polling" | "now">,
): LoopRow => ({
  ...loopRow(factory, automation, read),
  run: (
    <RunNow
      factory={factory}
      name={automation.name}
      title={nameOf(automation)}
      text="Run now"
      look="row"
    />
  ),
  toggle: <AutomationSwitch bare factory={factory} automation={automation} />,
});

function rowsOf(factory: string, data: ListData, now: string): LoopRow[] {
  const { automations, polling, complaints } = data;
  const rows = automations
    .filter(isLoop)
    .map((one) => automationRow(factory, one, { polling, now }));
  if (complaints === undefined) return rows;
  const row = complaintsRow(complaints);
  const toggle = (
    <ComplaintsSwitch
      factory={factory}
      title={row.title}
      enabled={complaints}
    />
  );
  return [...rows, { ...row, toggle }];
}

export function Loops({ factory }: { readonly factory: string }) {
  const { ask } = useServices();
  const { data, isError } = useQuery(automationsQuery(ask, factory));
  // What counts down goes on between two answers of the server.
  const now = useClockTime(data?.now ?? "");
  const rows = data === undefined ? [] : rowsOf(factory, data, now);
  const loading = data === undefined && !isError;
  return (
    <Section
      title="Loops"
      look="rows"
      beside={
        data !== undefined && <CountPill count={rows.length} label="loops" />
      }
      action={<NewLoopLink factory={factory} size="small" />}
    >
      <Content
        state={
          loading
            ? { kind: "loading", label: "Loading the loops" }
            : { kind: "ready" }
        }
      >
        <LoopList
          label="Loops of this factory"
          rows={rows}
          empty={
            data === undefined && !loading
              ? "The loops cannot be read from the control room's server"
              : data?.problem === undefined
                ? "This factory has no loop yet"
                : `The loops are not known: ${data.problem}`
          }
        />
      </Content>
    </Section>
  );
}
