/**
 * Machine, Read this factory from: the checkout or a branch, which one it is now and at which
 * commit. Choosing the other way first says what it does, and changes nothing until it is
 * confirmed; it is what `ofs register --worktree` and `--branch` do.
 */
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { TextField } from "../../kit/field.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import {
  SettingBlock,
  SettingFacts,
  SettingNote,
  SettingOptions,
  SettingsSection,
} from "../../kit/settings.tsx";
import { Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import { source, useSettingActs } from "./acts.ts";
import type { Shown } from "./parts.ts";
import { sourceQuery } from "./reads.ts";
import { commitWords, folderWords, sourceOf, sourceWords } from "./words.ts";

const LEGEND = "Read this factory from";

const WAYS = [
  {
    value: "worktree",
    label: "Working tree",
    detail:
      "The registered folder as it is now, including uncommitted edits. For trying changes to the factory.",
  },
  {
    value: "branch",
    label: "Branch",
    detail:
      "The files as committed on a branch. The checkout isn't touched. For running what's on main.",
  },
];

const KEPT = "Tasks that were started before keep where they read it from.";

const DOES = {
  worktree: `Tasks started from now on read the factory from the registered folder as it is then, with edits that are not committed. ${KEPT}`,
  branch: `Tasks started from now on read the factory as it is committed on this branch. ${KEPT}`,
};

type Way = keyof typeof DOES;

/** What the chosen way does, and the two answers to it. */
function Confirm(props: {
  readonly factory: string;
  readonly way: Way;
  /** The branch it is read from now. */
  readonly now: string | undefined;
  readonly acting: ReturnType<typeof useSettingActs>;
  readonly close: () => void;
}) {
  const { factory, way, now, acting, close } = props;
  const [typed, setTyped] = useState(now ?? "");
  const branch = typed.trim();
  const ready = way === "worktree" || (branch !== "" && branch !== now);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || acting.busy) return;
    acting.give(
      source(
        way === "worktree"
          ? { factory, from: "checkout" }
          : { factory, from: "branch", branch },
      ),
      close,
    );
  };
  return (
    <form
      onSubmit={submit}
      aria-label={
        way === "worktree" ? "Read from the working tree" : "Read from a branch"
      }
    >
      <Stack gap="snug">
        <Text text={DOES[way]} />
        {way === "branch" && (
          <TextField
            label="Branch"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            hint="As git names it here: main, or origin/main for the remote's, which is fetched before each task."
            autoComplete="off"
            spellCheck={false}
          />
        )}
        <Row gap="small">
          <Button
            look="primary"
            size="setting"
            type="submit"
            aria-disabled={!ready}
            loading={acting.busy}
            loadingLabel="Changing"
          >
            {way === "worktree"
              ? "Read from the working tree"
              : "Read from this branch"}
          </Button>
          <Button size="setting" onClick={close}>
            Not now
          </Button>
        </Row>
      </Stack>
    </form>
  );
}

/** Every factory of this machine: where its folder is, and where it is read from. */
const Registered = ({ name, doctor }: Pick<Shown, "name" | "doctor">) => (
  <SettingFacts
    title="Registered on this machine"
    facts={doctor.factories.map((factory) => {
      const where = folderWords(factory);
      return {
        label: factory.name,
        value: where.text,
        mono: where.mono,
        under: [
          sourceWords(factory),
          ...(factory.limit === undefined
            ? []
            : [`at most ${factory.limit} of its tasks at once`]),
          ...(factory.name === name ? ["this factory"] : []),
        ].join(" · "),
      };
    })}
  />
);

/** Where this factory's folder is, where it is read from now, and at which commit. */
function Now({ factory, here }: Pick<Shown, "factory" | "here">) {
  const { ask } = useServices();
  const { data: read } = useQuery(sourceQuery(ask, factory));
  const folder: ReturnType<typeof folderWords> =
    here === undefined
      ? { text: "The machine config cannot be read", mono: false }
      : folderWords(here);
  return (
    <SettingFacts
      title="Now"
      facts={[
        fact("Folder", folder),
        {
          label: "Read from",
          value: here === undefined ? "Not known" : sourceWords(here),
        },
        fact("Commit", commitWords(read)),
      ]}
    />
  );
}

const fact = (label: string, said: ReturnType<typeof commitWords>) => ({
  label,
  value: said.text,
  mono: said.mono,
  ...(said.under !== undefined && { under: said.under }),
});

export function Source({ factory, here, name, doctor }: Shown) {
  const acting = useSettingActs();
  const [asked, setAsked] = useState<Way>();
  const now = here === undefined ? undefined : sourceOf(here);
  const off =
    here === undefined ? "The machine config cannot be read" : acting.off;
  return (
    <SettingsSection
      title={LEGEND}
      lead="Where new tasks read factory.yaml, prompts and scripts. A task keeps the definition it started with."
    >
      <SettingBlock>
        <SettingOptions
          legend={LEGEND}
          chosen={asked ?? now}
          off={off}
          onChoose={(value) => {
            // The branch may be changed for another; the working tree is one.
            if (value === "branch") setAsked("branch");
            else setAsked(now === "worktree" ? undefined : "worktree");
          }}
          options={WAYS}
        />
        {asked !== undefined && off === undefined && (
          <Confirm
            key={asked}
            factory={factory}
            way={asked}
            now={here?.branch}
            acting={acting}
            close={() => setAsked(undefined)}
          />
        )}
      </SettingBlock>
      {here !== undefined && off !== undefined && (
        <SettingNote>{off}</SettingNote>
      )}
      <SettingBlock gap="large">
        <Now factory={factory} here={here} />
      </SettingBlock>
      <SettingBlock label="The same in a terminal">
        <Command look="quiet" command="ofs register <path> --branch <name>" />
        <Command look="quiet" command="ofs register <path> --worktree" />
      </SettingBlock>
      <SettingBlock gap="large">
        <Registered name={name} doctor={doctor} />
      </SettingBlock>
    </SettingsSection>
  );
}
