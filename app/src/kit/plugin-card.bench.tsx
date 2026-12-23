/** The card of one plugin of a factory, in every state of its deliveries. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Command } from "./command.tsx";
import { Off } from "./off.tsx";
import { PluginCard, PluginCards } from "./plugin-card.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const acts = (name: string) => (
  <>
    <Off text="Sync now" about={name} />
    <Off text="Disable on this factory" about={name} />
  </>
);

const FACTS = [
  { label: "Last successful sync", value: "4m ago" },
  { label: "Last attempt", value: "4m ago" },
  { label: "Behind by", value: "Up to date" },
  { label: "Next try", value: "With the next event" },
];

const LINE = {
  label: "Adds",
  counts: [
    { count: 3, of: "views" },
    { count: 4, of: "kinds of event" },
    { count: 1240, of: "events delivered" },
  ],
};

const healthy = (surface: string) => (
  <PluginCard
    name="Checks"
    id="example.checks 0.1.0"
    state={{ state: "ok", word: "Up to date" }}
    acts={acts(`Checks, on the ${surface}`)}
    facts={FACTS}
    line={LINE}
  />
);

const STATES: readonly BenchState[] = [
  {
    name: "Up to date",
    draw: (surface) => (
      <PluginCards label={`One plugin, on the ${surface}`}>
        {healthy(surface)}
      </PluginCards>
    ),
  },
  {
    name: "Every state of delivery",
    draw: (surface) => (
      <PluginCards label={`Plugins by state, on the ${surface}`}>
        {healthy(surface)}
        <PluginCard
          name="Late"
          id="example.late 0.1.0"
          state={{ state: "warn", word: "Behind · retrying" }}
          facts={[
            { label: "Last successful sync", value: "2h ago" },
            { label: "Last attempt", value: "Not recorded", quiet: true },
            { label: "Behind by", value: "2 failed deliveries" },
            { label: "Next try", value: "In 11m" },
          ]}
          line={LINE}
        />
        <PluginCard
          name="New here"
          id="example.new 0.1.0"
          state={{ state: "held", word: "Never synced" }}
          facts={[
            { label: "Last successful sync", value: "Never", quiet: true },
            { label: "Last attempt", value: "Never", quiet: true },
            { label: "Behind by", value: "Up to date" },
            { label: "Next try", value: "With the next event" },
          ]}
        />
        <PluginCard
          name="Slow sync"
          id="example.slow 0.1.0"
          state={{ state: "fail", word: "Paused" }}
          facts={[
            { label: "Last successful sync", value: "1d ago" },
            { label: "Last attempt", value: "2h ago" },
            { label: "Behind by", value: "5 failed deliveries" },
            { label: "Next try", value: "Paused" },
          ]}
          line={LINE}
          notes={[
            {
              id: "paused",
              tone: "fail",
              text: "Its deliveries failed too often, so it is sent nothing.",
              next: (
                <Command
                  look="quiet"
                  command="ofs plugin doctor example.slow"
                />
              ),
            },
            {
              id: "skipped",
              tone: "warn",
              text: "2 events were left out because the runtime could not publish them.",
            },
          ]}
        />
      </PluginCards>
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <PluginCards label={`A plugin with long text, on the ${surface}`}>
        <PluginCard
          name={LONG}
          id={UNBROKEN}
          state={{ state: "warn", word: "Behind · retrying" }}
          acts={acts(`long, on the ${surface}`)}
          facts={FACTS.map((fact) => ({ ...fact, value: LONG }))}
          line={LINE}
          notes={[{ id: "long", tone: "warn", text: `${LONG} ${UNBROKEN}` }]}
        />
      </PluginCards>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "plugin-card", title: "Plugin card", states: STATES },
];
