/**
 * Landing: how a finished change reaches the target branch, the checks beside the review, what
 * happens when that branch is red, and the tag that names a task. The factory's file sets all of
 * it, so each section shows what is set, the line it is set on, and nothing that can be changed.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Content } from "../../kit/data-state.tsx";
import {
  DeclaredField,
  DeclaredIn,
  DeclaredLead,
  DeclaredNotice,
  DeclaredOptions,
  DeclaredPreview,
  DeclaredRow,
  DeclaredScript,
  DeclaredSegments,
} from "../../kit/declared.tsx";
import {
  Setting,
  SettingBlock,
  SettingNote,
  SettingsSection,
} from "../../kit/settings.tsx";
import { useServices } from "../../shell/services.ts";
import {
  branchOf,
  EARLY_WORDS,
  landingWays,
  ownCheckWords,
  reachesWords,
  redWays,
  redWords,
  watchWords,
} from "./landing-words.ts";
import type { GroupPart, Shown } from "./parts.ts";
import { type LandingData, landingQuery, type RedData } from "./reads.ts";

type Read = LandingData | null | undefined;

function useLanding(factory: string): Read {
  const { ask } = useServices();
  const { data, isError } = useQuery(landingQuery(ask, factory));
  return data === undefined && isError ? null : data;
}

/** What is said under a part the answer does not have. */
function unsaid(landing: LandingData | null): string {
  if (landing === null) return "The server does not say.";
  return landing.problem === undefined
    ? "This factory's file doesn't say."
    : "This factory's file can't be read here, so what it says is not known.";
}

/** Until the answer is here a section holds its place, and says that it is awaited. */
const Awaited = (props: {
  readonly landing: Read;
  readonly what: string;
  readonly children: ReactNode;
}) => (
  <Content
    state={
      props.landing === undefined
        ? { kind: "loading", label: `Loading ${props.what}` }
        : { kind: "ready" }
    }
  >
    {props.children}
  </Content>
);

/** Under a part: the line it is set on, or that nothing says it. */
const SetOn = (props: {
  readonly landing: Read;
  readonly part: { readonly line?: number | undefined } | undefined;
  readonly about: string;
}) =>
  props.part === undefined ? (
    <SettingNote>{unsaid(props.landing ?? null)}</SettingNote>
  ) : (
    <DeclaredIn line={props.part.line} about={props.about} />
  );

/** The file sets it to something this page has no words for. */
const Unknown = (props: { readonly children: ReactNode }) => (
  <DeclaredNotice tone="warn">{props.children}</DeclaredNotice>
);

function Lands({ factory }: Shown) {
  const landing = useLanding(factory);
  const lands = landing?.lands;
  return (
    <SettingsSection
      title="How a change lands"
      lead={<DeclaredLead text={reachesWords(landing)} />}
    >
      <Awaited landing={landing} what="how a change lands">
        <SettingBlock>
          <DeclaredOptions
            legend="How a change lands"
            set={lands !== undefined}
            chosen={lands?.by}
            options={landingWays(branchOf(landing), lands?.by)}
          />
        </SettingBlock>
        <SetOn landing={landing} part={lands} about="how a change lands" />
        {lands !== undefined && lands.by === undefined && (
          <Unknown>
            The file sets a way of landing that this page doesn't know.
          </Unknown>
        )}
        {landing?.lands?.by === "direct" && (
          <DeclaredNotice tone="warn">{ownCheckWords(landing)}</DeclaredNotice>
        )}
      </Awaited>
    </SettingsSection>
  );
}

function OtherSystems({ factory }: Shown) {
  const landing = useLanding(factory);
  const early = landing?.early;
  const chosen = early === undefined ? undefined : early.wait ? "wait" : "off";
  return (
    <SettingsSection
      title="Other systems during review"
      lead={
        <DeclaredLead text="One more check run per round, which can cost money on a paid runner. In exchange, a fault on another operating system comes back with the review instead of after shipping." />
      }
    >
      <Awaited landing={landing} what="the checks during review">
        <DeclaredRow>
          <Setting
            label="Check on other systems"
            under={chosen === undefined ? undefined : EARLY_WORDS[chosen]}
          >
            <DeclaredSegments
              legend="Check on other systems during review"
              set={early !== undefined}
              chosen={chosen}
              options={[
                { value: "off", label: "Off" },
                { value: "wait", label: "Wait for both" },
              ]}
            />
          </Setting>
        </DeclaredRow>
        <SetOn landing={landing} part={early} about="the check during review" />
      </Awaited>
    </SettingsSection>
  );
}

/** What to know of what the file sets for a red branch. */
function RedNotices(props: { readonly red: RedData; readonly main: string }) {
  const { red, main } = props;
  const off = watchWords(red, main);
  const follows = red.does === undefined ? undefined : redWords(red.does, main);
  return (
    <>
      {red.does === undefined && (
        <Unknown>
          The file names the script {red.script}, which can't be read here, so
          what it does first is not known.
        </Unknown>
      )}
      {off !== undefined && <DeclaredNotice tone="warn">{off}</DeclaredNotice>}
      {follows !== undefined && <DeclaredNotice>{follows}</DeclaredNotice>}
    </>
  );
}

function TurnsRed({ factory }: Shown) {
  const landing = useLanding(factory);
  const red = landing?.red;
  const main = branchOf(landing);
  const custom =
    red?.does === "custom" ? <DeclaredScript script={red.script} /> : undefined;
  return (
    <SettingsSection
      title="When main turns red"
      lead={
        <DeclaredLead
          text={`What the factory does first when a check fails on ${main} after one of its changes lands.`}
        />
      }
    >
      <Awaited landing={landing} what="what happens when main turns red">
        <SettingBlock>
          <DeclaredOptions
            legend="When the main branch turns red"
            across
            set={red !== undefined}
            chosen={red?.does}
            options={redWays(main, red !== undefined, custom)}
          />
        </SettingBlock>
        <SetOn
          landing={landing}
          part={red}
          about="what happens when main turns red"
        />
        {red !== undefined && <RedNotices red={red} main={main} />}
      </Awaited>
    </SettingsSection>
  );
}

/** A made-up commit: its title, and the id of a task as the runtime makes them. */
const COMMIT = "Keep the cart when a session ends";
const TASK = "t-k3m9qa";

function CommitTag({ factory }: Shown) {
  const landing = useLanding(factory);
  const set = landing?.tag;
  const refused = set !== undefined && set.tag === undefined;
  const tag = set === undefined ? landing?.defaultTag : set.tag;
  return (
    <SettingsSection
      title="Commit tag"
      lead={
        <DeclaredLead text="The label written on each change so it can be traced back to its task, from the forge or from git log." />
      }
    >
      <Awaited landing={landing} what="the commit tag">
        <DeclaredRow>
          <Setting label="Tag" under="Letters, digits and hyphens.">
            <DeclaredField
              label="Commit tag"
              set={set !== undefined}
              value={tag ?? ""}
            />
          </Setting>
        </DeclaredRow>
        {tag !== undefined && (
          <DeclaredPreview
            title="How it reads on a commit"
            text={COMMIT}
            last={`${tag}: ${TASK}`}
          />
        )}
        {landing !== undefined &&
        landing !== null &&
        landing.problem === undefined &&
        set === undefined ? (
          <SettingNote>
            This factory's file doesn't say, so the runtime writes its default.
          </SettingNote>
        ) : (
          <SetOn landing={landing} part={set} about="the tag" />
        )}
        {refused && (
          <Unknown>
            The file sets a tag that can't be used. A tag holds letters, digits
            and hyphens only.
          </Unknown>
        )}
      </Awaited>
    </SettingsSection>
  );
}

export const LANDING: GroupPart = {
  id: "landing",
  label: "Landing",
  sections: [
    { id: "lands", title: "How a change lands", Body: Lands },
    { id: "other-systems", title: "Other systems", Body: OtherSystems },
    { id: "main-red", title: "When main turns red", Body: TurnsRed },
    { id: "tag", title: "Commit tag", Body: CommitTag },
  ],
};
