/** Gates and autonomy: who answers a gate, when one may go on without a person, and improvement. */
import { useQuery } from "@tanstack/react-query";
import { Command } from "../../kit/command.tsx";
import { Link } from "../../kit/link.tsx";
import { Off } from "../../kit/off.tsx";
import {
  Setting,
  SettingBlock,
  SettingCode,
  SettingList,
  SettingNote,
  SettingsSection,
  SettingValue,
} from "../../kit/settings.tsx";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import type { GroupPart, Shown } from "./parts.ts";
import { improveSettingsQuery } from "./reads.ts";
import { delegateWords } from "./words.ts";

const NOT_BUILT = <SettingValue text="Not built yet" look="quiet" />;

function Answering({ doctor }: Shown) {
  const { delegates } = doctor;
  return (
    <SettingsSection
      title="Answering in this app"
      lead="The control room answers gates and sends messages as whoever started it: a person, or a delegate within what this machine's config gives it. Any other, such as one started with --read-only, does neither. A gate can be answered in a terminal too."
    >
      <Setting
        label="Session"
        under="Who is at this page is the server's to say. The page holds no PIN and no lock."
      >
        <Off
          size="setting"
          text="End session"
          about="ends the session of this browser"
        />
      </Setting>
      <SettingBlock label="Answer a gate">
        <Command look="quiet" command="ofs answer <gate> <choice>" />
      </SettingBlock>
      <SettingBlock
        label={
          delegates.length === 0
            ? "Delegates: this machine declares none"
            : "Delegates this machine declares"
        }
      >
        {delegates.length > 0 && (
          <SettingList
            label="Delegates"
            items={delegates.map((delegate) => ({
              name: delegate.name,
              end: (
                <SettingValue
                  text={delegateWords(delegate)}
                  known={delegateWords(delegate, String)}
                  look="quiet"
                />
              ),
            }))}
          />
        )}
        <Command
          look="quiet"
          command="ofs answer <gate> <choice> --as <delegate>"
        />
      </SettingBlock>
      <SettingNote>
        <SettingCode text="delegates" /> in the machine config names each and
        what it may do: the gates it may answer, the factories whose changed
        files it may accept, and the commands it may run for their tasks.
      </SettingNote>
      <Setting label="Add a delegate">
        <Off
          size="setting"
          text="Add a delegate"
          about="adds a delegate to the machine config"
        />
      </Setting>
    </SettingsSection>
  );
}

const Autonomy = () => (
  <SettingsSection
    title="Autonomy"
    lead="When a gate may go on without a person. Defined in factory.yaml and shown read-only here."
  >
    <Setting
      label="Autonomy policy"
      under="It records what it would decide; you're still asked until the record allows enforce."
    >
      {NOT_BUILT}
      <Off
        size="setting"
        text="View policy"
        about="opens the autonomy policy of a gate"
      />
    </Setting>
  </SettingsSection>
);

/** A number of the factory's file with its unit, or that the server does not give it. */
const said = (value: number | undefined, unit: string) =>
  value === undefined ? (
    <SettingValue text="The server does not say" look="quiet" />
  ) : (
    <SettingValue text={`${value.toLocaleString("en-US")} ${unit}`} />
  );

function Improvement({ factory }: Shown) {
  const { ask } = useServices();
  const { data: settings } = useQuery(improveSettingsQuery(ask, factory));
  return (
    <SettingsSection
      title="Improvement"
      lead={
        <>
          Defined in factory.yaml under <SettingCode text="x-ofs.improve" /> and
          shown read-only here. Proposals arrive on{" "}
          <Link
            small
            text="Improvement"
            to={{ kind: "inside", path: placeOf(factory, "improvement") }}
          />
          .
        </>
      }
    >
      <Setting
        label="A pattern is a candidate at"
        under="How many signals of one kind it takes."
      >
        {said(settings?.minSignals, "signals")}
      </Setting>
      <Setting label="Seen in at least">
        {said(settings?.minTasks, "tasks")}
      </Setting>
      <Setting label="Schedule" under="Tasks start only while the runner runs.">
        {NOT_BUILT}
      </Setting>
      <Setting label="Review" under="Who answers a proposal.">
        {NOT_BUILT}
      </Setting>
      <Setting
        label="Unvalidated scorers"
        under="A scorer's failing scores count once it is validated; nothing counts them before."
      >
        <SettingValue text="Not counted" />
      </Setting>
      <Setting label="factory.yaml" mono>
        <Off
          size="setting"
          text="Open in editor"
          about="opens the factory's file in an editor"
        />
      </Setting>
    </SettingsSection>
  );
}

export const GATES: GroupPart = {
  id: "gates",
  label: "Gates and autonomy",
  sections: [
    { id: "answering", title: "Answering in this app", Body: Answering },
    { id: "autonomy", title: "Autonomy", Body: Autonomy },
    {
      id: "improvement",
      title: "Improvement",
      of: "improvement",
      Body: Improvement,
    },
  ],
};
