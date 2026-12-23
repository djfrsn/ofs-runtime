/**
 * Integrations, Plugins: the plugins that are enabled for this factory, each with how its deliveries
 * stand, then those of the machine that are not, and the records kept of plugins that are gone.
 * It is what `ofs plugin list` says, read from the files the host keeps: no plugin is started or
 * asked for this page. Nothing here changes a plugin; each control is drawn off, with the command.
 */
import {
  type ContributionsData,
  type PluginData,
} from "../../contributions/reads.ts";
import {
  FactoryPanelsPlace,
  useContributed,
} from "../../contributions/places.tsx";
import { Command } from "../../kit/command.tsx";
import { Off } from "../../kit/off.tsx";
import {
  PluginCard,
  PluginCards,
  type PluginNote,
} from "../../kit/plugin-card.tsx";
import {
  SettingBlock,
  SettingList,
  SettingNote,
  SettingsSection,
  SettingValue,
} from "../../kit/settings.tsx";
import { Hint } from "../../kit/text.tsx";
import type { Shown } from "./parts.ts";
import {
  countsOf,
  elsewhereWords,
  factsOf,
  recordsWords,
  skippedWords,
  stateOf,
} from "./plugin-words.ts";

const LEAD =
  "Plugins enabled on this factory and how their sync is doing. Plugins are installed per machine from a terminal.";

function notesOf(
  plugin: PluginData,
  enabled: NonNullable<PluginData["enabled"]>,
  now: string,
  factory: string,
): PluginNote[] {
  const notes: PluginNote[] = [];
  const again = (
    <Command
      look="quiet"
      command={`ofs plugin enable ${plugin.id} --factory ${factory}`}
    />
  );
  if (enabled.asksMore)
    notes.push({
      id: "asks",
      tone: "warn",
      text: "Its manifest now asks for more than was granted, so it is not started. Enabling it again grants what it asks for now.",
      next: again,
    });
  if (enabled.delivery.state === "paused")
    notes.push({
      id: "paused",
      tone: "fail",
      text: "Its deliveries failed too often, so it is sent nothing. What it adds to the pages is from before. Find out why, then enable it again.",
      next: (
        <>
          <Command look="quiet" command={`ofs plugin doctor ${plugin.id}`} />
          {again}
        </>
      ),
    });
  const skipped = skippedWords(enabled.delivery, now);
  if (skipped !== undefined)
    notes.push({ id: "skipped", tone: "warn", text: skipped });
  return notes;
}

function Enabled(props: {
  readonly data: ContributionsData;
  readonly name: string;
}) {
  const { data, name } = props;
  const cards = data.plugins.flatMap((plugin) =>
    plugin.enabled === undefined ? [] : [{ plugin, enabled: plugin.enabled }],
  );
  if (cards.length === 0)
    return <SettingNote>No plugin is enabled for this factory.</SettingNote>;
  return (
    <PluginCards label="Plugins enabled for this factory">
      {cards.map(({ plugin, enabled }) => (
        <PluginCard
          key={plugin.id}
          name={plugin.name}
          id={`${plugin.id} ${plugin.version}`}
          state={stateOf(enabled)}
          acts={
            <>
              <Off text="Sync now" about={plugin.name} />
              <Off text="Disable on this factory" about={plugin.name} />
            </>
          }
          facts={factsOf(enabled, data.now)}
          line={{ label: "Adds", counts: countsOf(plugin, enabled) }}
          notes={notesOf(plugin, enabled, data.now, name)}
        />
      ))}
    </PluginCards>
  );
}

/** The plugins of the machine that this factory does not use, and what is kept of those gone. */
function Others({ data }: { readonly data: ContributionsData }) {
  const others = data.plugins.filter(({ enabled }) => enabled === undefined);
  return (
    <>
      {others.length > 0 && (
        <SettingBlock label="On this machine, not enabled for this factory">
          <SettingList
            label="Plugins that are not enabled for this factory"
            items={others.map((plugin) => ({
              name: `${plugin.name} (${plugin.id} ${plugin.version})`,
              end: <SettingValue text={elsewhereWords(plugin)} look="quiet" />,
            }))}
          />
        </SettingBlock>
      )}
      {data.kept.length > 0 && (
        <SettingBlock label="No longer installed. What they recorded for this factory is kept, and shown where it belongs">
          <SettingList
            label="Records kept of plugins that are no longer installed"
            items={data.kept.map(({ plugin, records }) => ({
              name: plugin,
              end: <SettingValue text={recordsWords(records)} look="quiet" />,
            }))}
          />
          <Command look="quiet" command="ofs plugin uninstall <id> --purge" />
        </SettingBlock>
      )}
      {data.failed.length > 0 && (
        <SettingBlock>
          <Hint
            text={`Could not be read: ${data.failed.join(", ")}`}
            detail="ofs plugin doctor says what is wrong."
          />
        </SettingBlock>
      )}
    </>
  );
}

export function Plugins({ factory, name }: Shown) {
  const { data, isError } = useContributed(factory);
  return (
    <SettingsSection title="Plugins" lead={LEAD}>
      {data !== undefined && (
        <SettingBlock>
          <Enabled data={data} name={name} />
        </SettingBlock>
      )}
      {data?.views.some(({ attach }) => attach === "factory") && (
        <SettingBlock label="What plugins add for this factory" gap="large">
          <FactoryPanelsPlace factory={factory} />
        </SettingBlock>
      )}
      {data === undefined && isError && (
        <SettingBlock>
          <Hint
            text="The plugins of this machine could not be read"
            detail="The page and the server may be of two versions. ofs plugin list says the same in a terminal."
          />
        </SettingBlock>
      )}
      <SettingBlock>
        <span>
          <Off text="Plugins" about="opens the plugins of this machine" />
        </span>
      </SettingBlock>
      {data !== undefined && <Others data={data} />}
      <SettingBlock label="To add a plugin to this factory, install it, then enable it. Disabling takes it back">
        <Command look="quiet" command="ofs plugin install <path>" />
        <Command
          look="quiet"
          command={`ofs plugin enable <id> --factory ${name}`}
        />
        <Command
          look="quiet"
          command={`ofs plugin disable <id> --factory ${name}`}
        />
      </SettingBlock>
    </SettingsSection>
  );
}
