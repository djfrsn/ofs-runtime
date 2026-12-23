/**
 * Metrics: how the tasks of one factory ended over a range, what they needed, and the same numbers
 * of the period before. Its tabs and measures come from a registry (`measures.ts`). It reads and
 * changes nothing; every number is the server's and leads to the tasks behind it.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Disclosure } from "../../kit/disclosure.tsx";
import { Icon } from "../../kit/icon.tsx";
import { KeyValue, type Pair } from "../../kit/key-value.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Menu } from "../../kit/menu.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { LiveFact } from "../../shell/live-words.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { RANGES, useChoices, withChoice } from "./choices.ts";
import { measuresOf, type Part, TABS } from "./measures.ts";
import { PartView, type Shown } from "./parts.tsx";
import { metricsQuery, type NumbersData } from "./reads.ts";
import { PLACEHOLDER } from "./placeholder.ts";
import { dayText } from "./words.ts";

/** The line under the page's title. */
export const about =
  "How the tasks of this factory ended and what they needed. A number leads to the tasks behind it.";

/** Beside the page's title: the range the numbers are of. */
export function Action() {
  const { range, set } = useChoices();
  const now = RANGES.find(({ value }) => value === range) ?? RANGES[0];
  return (
    <Menu
      label="Range"
      trigger={
        <Button>
          {now.label}
          <Icon name="open" />
        </Button>
      }
      choices={RANGES.map(({ value, label }) => ({ value, label }))}
      value={range}
      onChoose={(next) => {
        const chosen = RANGES.find(({ value }) => value === next);
        if (chosen !== undefined) set({ range: chosen.value });
      }}
    />
  );
}

/** `on 2026-01-15` for one day, `from 2026-01-09 to 2026-01-15` for more. */
function spanText(from: string, to: string): string {
  const [first, last] = [dayText(from), dayText(to)];
  return first === last ? `on ${first}` : `from ${first} to ${last}`;
}

/** The days the numbers are of, and those they are compared with. */
function daysWords(data: NumbersData, before: string): string {
  const { range, finished, previous } = data;
  if (range.allTime === true)
    return finished === undefined
      ? "Every task that has finished."
      : `Every task that has finished: the first on ${dayText(finished.first)}, the last on ${dayText(finished.last)}.`;
  const days = `Tasks that finished ${spanText(range.from, range.to)}.`;
  return previous === undefined || before === ""
    ? days
    : `${days} Before: ${before}, ${spanText(previous.from, previous.to)}.`;
}

/** What each number of the parts means, in the words the server sent. */
function definitionsOf(parts: readonly Part[], data: NumbersData): Pair[] {
  const named = parts.flatMap((part) =>
    part.kind === "table" && part.named !== undefined
      ? [{ id: part.named.id, label: part.title }]
      : [],
  );
  return [
    { id: "range", label: "Range" },
    ...measuresOf(parts),
    ...named,
    { id: "split", label: "Split" },
  ].flatMap(({ id, label }) => {
    const text = data.definitions[id];
    return text === undefined ? [] : [{ label, value: { type: "text", text } }];
  });
}

/** Why there is no number to show, where there is none. */
function NoNumbers(props: {
  readonly data: NumbersData;
  readonly address: string;
}) {
  const { data, address } = props;
  const { wider, finishedEver, unreadable, range } = data;
  if (unreadable !== undefined)
    return (
      <Unavailable
        what="The state of this factory cannot be read, so it has no numbers."
        next={unreadable.message}
      />
    );
  if (finishedEver === 0)
    return (
      <Empty
        what="No task of this factory has finished yet."
        next="The numbers count tasks that completed, failed or were cancelled. They appear here as tasks finish."
        action={<Command command={'ofs run "<what you want done>"'} />}
      />
    );
  const all = finishedEver.toLocaleString("en-US");
  const ever = `${all} ${finishedEver === 1 ? "task has" : "tasks have"} finished in this factory in all.`;
  const chosen = RANGES.find(({ value }) => value === range.kind);
  const where = (chosen?.label ?? range.label).toLowerCase();
  const next = RANGES.find(({ value }) => value === wider?.kind);
  if (wider === undefined || next === undefined)
    return (
      <Empty what={`No task finished in this range: ${where}.`} next={ever} />
    );
  const found = wider.tasks.toLocaleString("en-US");
  return (
    <Empty
      what={`No task finished in this range: ${where}.`}
      next={`${ever} ${found} of them finished in the range “${next.label.toLowerCase()}”.`}
      action={
        <ButtonLink
          text={`Show ${next.label.toLowerCase()}`}
          to={{
            kind: "inside",
            path: withChoice(address, { range: next.value }),
          }}
        />
      }
    />
  );
}

function TabBody(props: {
  readonly parts: readonly Part[];
  readonly shown: Shown;
  readonly address: string;
}) {
  const { parts, shown, address } = props;
  const { data, loading } = shown;
  const none = !loading && (data.unreadable !== undefined || data.tasks === 0);
  const definitions = definitionsOf(parts, data);
  return (
    <Stack>
      <Row apart gap="small">
        <Content
          state={
            loading
              ? { kind: "loading", label: "Loading the numbers" }
              : { kind: "ready" }
          }
        >
          <Text look="note" figures text={daysWords(data, shown.before)} />
        </Content>
        <LiveFact />
      </Row>
      {none ? (
        <NoNumbers data={data} address={address} />
      ) : (
        parts.map((part) => (
          <PartView
            key={part.kind === "stats" ? "stats" : part.id}
            part={part}
            shown={shown}
          />
        ))
      )}
      {!none && !loading && definitions.length > 0 && (
        <Disclosure
          title="What each number means"
          beside="as the runtime computes it"
        >
          <KeyValue pairs={definitions} />
        </Disclosure>
      )}
    </Stack>
  );
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const { tab, range, split, address, set } = useChoices();
  const answer = useQuery({
    ...metricsQuery(ask, factory, range, split),
    // The numbers of the range before stay in place until those of the new one are here.
    placeholderData: keepPreviousData,
  });
  const { data: known, isError, dataUpdatedAt, isPlaceholderData } = answer;
  if (known === undefined && isError)
    return (
      <Unavailable
        what="The numbers of this factory cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui --next" />}
      />
    );
  const shown: Shown = {
    factory,
    data: known ?? PLACEHOLDER,
    before: RANGES.find(({ value }) => value === range)?.before ?? "",
    split,
    onSplit: (next) => set({ split: next }),
    loading: known === undefined || isPlaceholderData,
  };
  const built = TABS.filter(({ parts }) => parts !== undefined);
  const at = built.find(({ id }) => id === tab) ?? built[0];
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Tabs
        label="Kinds of measures"
        value={at?.id ?? ""}
        onChange={(next) => set({ tab: next === built[0]?.id ? "" : next })}
        items={TABS.map(({ id, label, parts }) => ({
          value: id,
          label,
          ...(parts === undefined
            ? { content: null, notBuilt: true }
            : {
                content: (
                  <TabBody parts={parts} shown={shown} address={address} />
                ),
              }),
        }))}
      />
    </Content>
  );
}
