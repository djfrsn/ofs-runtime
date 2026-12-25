/**
 * The Spend and the Efficiency tabs of Metrics: both read the spend of the factory (`/api/spend`)
 * in one answer, under the filters the Reliability tab has.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { useServices } from "../../shell/services.ts";
import { RANGES, useChoices } from "./choices.ts";
import { EfficiencyTab } from "./efficiency.tsx";
import type { Tab } from "./measures.ts";
import { Filters, TabRow } from "./head.tsx";
import { SpendTab } from "./spend.tsx";
import type { SpendShown } from "./spend-parts.tsx";
import { SPEND_PLACEHOLDER } from "./spend-placeholder.ts";
import { spendQuery } from "./spend-reads.ts";

function Body(props: { readonly tab: Tab; readonly shown: SpendShown }) {
  const { tab, shown } = props;
  const { data, loading } = shown;
  return (
    <Stack>
      <Filters
        automations={loading ? [] : data.automations}
        workers={loading ? [] : data.workers}
      />
      {data.unreadable !== undefined ? (
        <Unavailable
          what="The state of this factory cannot be read, so it has no numbers."
          next={data.unreadable.message}
        />
      ) : tab.id === "efficiency" ? (
        <EfficiencyTab shown={shown} />
      ) : (
        <SpendTab shown={shown} />
      )}
    </Stack>
  );
}

export function SpendTabs(props: {
  readonly factory: string;
  readonly open: Tab;
}) {
  const { factory, open } = props;
  const { ask } = useServices();
  const { range, automation, worker } = useChoices();
  const answer = useQuery({
    ...spendQuery(ask, factory, { range, automation, worker }),
    // The numbers of the range before stay in place until those of the new one are here.
    placeholderData: keepPreviousData,
  });
  const { data: known, isError, dataUpdatedAt, isPlaceholderData } = answer;
  if (known === undefined && isError)
    return (
      <Unavailable
        what="The spend of this factory cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui" />}
      />
    );
  const at = RANGES.find(({ value }) => value === range);
  const shown: SpendShown = {
    factory,
    data: known ?? SPEND_PLACEHOLDER,
    range: (at?.label ?? "").toLowerCase(),
    previous: at?.previous ?? "",
    loading: known === undefined || isPlaceholderData,
  };
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <TabRow factory={factory} open={open}>
        <Body tab={open} shown={shown} />
      </TabRow>
    </Content>
  );
}
