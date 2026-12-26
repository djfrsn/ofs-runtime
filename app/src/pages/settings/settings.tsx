/**
 * Factory settings: what this machine is set up as for the factory, in six groups, each a tab
 * (`/<factory>/settings/<group>`), and one section of a group alone
 * (`/<factory>/settings/<group>/<section>`). A setting of the machine is changed here by a
 * person (`acts.ts`); a setting of the factory is in its repository, and is shown. How the page
 * looks (App) and whether the system says it when a gate opens are kept in the browser.
 */
import { useQuery } from "@tanstack/react-query";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Settings, SettingsPage } from "../../kit/settings.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import {
  type Shows,
  switchAddress,
  useShows,
} from "../../shell/experimental.ts";
import { placeOf, useGo } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { AGENTS } from "./agents.tsx";
import { APP } from "./app.tsx";
import { GATES } from "./gates.tsx";
import { INTEGRATIONS } from "./integrations.tsx";
import { LANDING } from "./landing.tsx";
import { MACHINE } from "./machine.tsx";
import type { GroupPart, SectionPart, Shown } from "./parts.ts";
import { type DoctorData, doctorQuery } from "./reads.ts";

const TITLE = "Factory settings";

export const GROUPS: readonly GroupPart[] = [
  MACHINE,
  AGENTS,
  GATES,
  LANDING,
  INTEGRATIONS,
  APP,
];

/** No part after the page in the address: the first group. */
const HERE: readonly string[] = [];

interface Place {
  readonly group: GroupPart | undefined;
  /** The one section the address names, of that group. */
  readonly section: SectionPart | undefined;
  /** The address names a group or a section the page does not have. */
  readonly unknown: boolean;
}

/** The groups with the sections that are shown: one of an experimental feature may not be. */
const groupsShown = (shows: Shows): readonly GroupPart[] =>
  GROUPS.map((group) => ({
    ...group,
    sections: group.sections.filter(({ of }) => of === undefined || shows(of)),
  }));

function placeAt(rest: readonly string[], groups: readonly GroupPart[]): Place {
  const [groupId, sectionId, ...more] = rest;
  const group = groups.find(({ id }) => id === (groupId ?? MACHINE.id));
  const section = group?.sections.find(({ id }) => id === sectionId);
  const unknown =
    group === undefined ||
    more.length > 0 ||
    (sectionId !== undefined && section === undefined);
  return { group, section, unknown };
}

/** Where the reader is: the page, and the section that is shown alone. */
function useCrumbs({ factory, rest = HERE }: PageProps): readonly Crumb[] {
  const { group, section, unknown } = placeAt(rest, groupsShown(useShows()));
  if (unknown || group === undefined || section === undefined)
    return [{ label: TITLE }];
  return [
    { label: TITLE, to: placeOf(factory, "settings", group.id) },
    { label: section.title },
  ];
}

export { useCrumbs as crumbs };

/** Laid out and not shown while the real answer loads, so that each part holds a place. */
const PLACEHOLDER: DoctorData = {
  now: "",
  config: "ok",
  runtime: { version: "0.0.0", home: "default" },
  runner: { alive: false, slotsUsed: 0 },
  agents: ["first", "second", "third"].map((type) => ({
    type,
    program: true,
    chosen: false,
    setUp: false,
  })),
  roles: [],
  limits: { parallelRuns: 0 },
  delegates: [],
  factories: [],
};

function Group(props: {
  readonly group: GroupPart;
  readonly only: SectionPart | undefined;
  readonly shown: Shown;
}) {
  const { group, only, shown } = props;
  const sections = only === undefined ? group.sections : [only];
  return (
    <Settings
      under="tabs"
      navTitle={`In ${group.label}`}
      nav={group.sections.map((section) => ({
        label: section.title,
        to: placeOf(shown.factory, "settings", group.id, section.id),
        current: section === only,
      }))}
    >
      {sections.map(({ id, Body }) => (
        <Body key={id} {...shown} />
      ))}
    </Settings>
  );
}

function Drawn(props: {
  readonly factory: string;
  readonly doctor: DoctorData;
  readonly place: Place;
  /** The address names a section of an experimental feature, and those are switched off. */
  readonly switchedOff: boolean;
}) {
  const { factory, doctor, place, switchedOff } = props;
  const go = useGo();
  const here = doctor.factories.find(({ id }) => id === factory);
  const name = here?.name ?? factory;
  const shown: Shown = { factory, here, name, doctor };
  const { group, section, unknown } = place;
  return (
    <Stack gap="medium">
      <ThingHead
        title={TITLE}
        about={`Settings for ${name}.`}
        aboutLook="line"
      />
      {switchedOff ? (
        <Empty
          what="Experimental, switched off"
          action={<a href={switchAddress(factory)}>Experimental settings</a>}
        />
      ) : unknown || group === undefined ? (
        <Empty
          what="The settings have no such part."
          next="The address names a group or a section this page does not have."
          action={<a href={placeOf(factory, "settings")}>Open the settings</a>}
        />
      ) : (
        <Tabs
          label="Groups of settings"
          look="page"
          of="thing"
          line="page"
          value={group.id}
          onChange={(id) => go(factory, "settings", id)}
          items={GROUPS.map((one) => ({
            value: one.id,
            label: one.label,
            content:
              one.id === group.id ? (
                <Group group={group} only={section} shown={shown} />
              ) : null,
          }))}
        />
      )}
    </Stack>
  );
}

function Whole({ factory, rest = HERE }: PageProps) {
  const { ask } = useServices();
  const query = useQuery(doctorQuery(ask));
  const place = placeAt(rest, groupsShown(useShows()));
  const switchedOff = place.unknown && !placeAt(rest, GROUPS).unknown;
  const at = { factory, place, switchedOff };
  const { data: known, isError, dataUpdatedAt } = query;
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        <ThingHead title={TITLE} />
        <Unavailable
          what="The server's answer about this machine cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
        />
      </Stack>
    );
  if (known === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the settings" }}>
        <Drawn {...at} doctor={PLACEHOLDER} />
      </Content>
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Drawn {...at} doctor={known} />
    </Content>
  );
}

export const Page = (props: PageProps) => (
  <SettingsPage>
    <Whole {...props} />
  </SettingsPage>
);
