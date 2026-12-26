/** How many slots each factory of this machine has, and changing that, as `ofs queue slots total` does. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SettingsSection, SettingValue } from "../../kit/settings.tsx";
import { slotWords } from "../../kit/slot-stepper.tsx";
import { SlotsTable } from "../../kit/slots-table.tsx";
import { useServices } from "../../shell/services.ts";
import { slotsTotal, useSettingActs } from "./acts.ts";
import { type SlotsData, slotsQuery } from "./slots-read.ts";

function Factories({ factories, unreadable, total = 0 }: SlotsData) {
  const acting = useSettingActs();
  const [said, say] = useState("");
  const versions = new Map(factories.map(({ id, version }) => [id, version]));
  return (
    <>
      <SlotsTable
        rows={factories.map(({ id, name, running, slots, own, reserved }) => ({
          id,
          name,
          note: own ? undefined : "Shares Parallel tasks",
          running,
          slots,
          least: reserved + 1,
        }))}
        unreadable={unreadable}
        total={{
          running: factories.reduce((all, { running }) => all + running, 0),
          slots: total,
        }}
        off={acting.off}
        onChange={({ id, name }, slots) => {
          // The last step is not answered yet: this one would be from a number that is no longer so.
          if (acting.busy) return;
          acting.give(
            slotsTotal({ factory: id, from: versions.get(id) ?? 0, slots }),
            () => say(`${name} ${slotWords(slots)}`),
          );
        }}
      />
      <span role="status" className="kit-spoken">
        {said}
      </span>
    </>
  );
}

export function Slots() {
  const { ask } = useServices();
  const { data, isPending } = useQuery(slotsQuery(ask));
  const isKnown = data !== undefined && data !== null;
  return (
    <SettingsSection
      title="Slots"
      lead="How many tasks each factory of this machine runs at once. Fewer stop no running task."
    >
      {isKnown && data.total !== undefined ? (
        <Factories {...data} />
      ) : (
        <SettingValue
          look="quiet"
          text={
            isPending
              ? "Asking"
              : isKnown
                ? "The machine config cannot be read"
                : "The server does not say"
          }
        />
      )}
    </SettingsSection>
  );
}
