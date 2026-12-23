/**
 * The second step (board Wiz2): the repositories the factory declares, each with whether this
 * machine has its checkout, and the folder to give for one that has none. The factory's name and
 * description are its files' and are shown, not edited.
 */
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Command } from "../kit/command.tsx";
import {
  PictureCaption,
  PictureRepos,
  PictureSidebar,
  WizardAvatarsOff,
  WizardFixLine,
  WizardRow,
  WizardRows,
  WizardRowsFoot,
  WizardSearchOff,
} from "../kit/wizard-parts.tsx";
import {
  Wizard,
  WizardArea,
  WizardBody,
  WizardBox,
  WizardBoxHead,
  WizardFoot,
  WizardGoLink,
  WizardHint,
  WizardInput,
  WizardLabel,
  WizardLine,
  WizardPill,
  WizardTextButton,
} from "../kit/wizard.tsx";
import { useServices } from "../shell/services.ts";
import { useFolderOf, usePerson, whyNoCheckout } from "./acts.ts";
import { SETUP, stepAddress } from "./address.ts";
import { type Factory, repositoriesQuery } from "./reads.ts";

const inside = (path: string) => ({ kind: "inside", path }) as const;

const WHY = {
  unmapped: "no checkout on this machine",
  gone: "the folder of its checkout is gone",
};

const HINT =
  "A clone of the repository, written whole: from / or from ~. Tasks work in worktrees of it.";

function Folder(props: {
  readonly name: string;
  readonly mapAs: string;
  readonly onDone: (notes: readonly string[]) => void;
}) {
  const folder = useFolderOf(props.mapAs, ({ notes }) => props.onDone(notes));
  const field = useId();
  const { refused, cannot } = folder;
  return (
    <>
      <WizardFixLine
        field={
          <WizardInput
            id={field}
            mono
            value={folder.path}
            placeholder="~/code/my-app"
            aria-label={`The folder of the checkout of ${props.name}`}
            aria-describedby={`${field}-hint`}
            aria-invalid={refused !== undefined}
            onChange={(event) => folder.setPath(event.target.value)}
            onKeyDown={folder.onKeyDown}
          />
        }
      >
        <WizardLine
          aria-disabled={!folder.may || undefined}
          onClick={folder.submit}
        >
          {folder.sending ? "Checking" : "Use folder"}
        </WizardLine>
      </WizardFixLine>
      {refused === undefined ? (
        <WizardHint
          id={`${field}-hint`}
          text={cannot === undefined ? HINT : `${cannot} In your terminal:`}
        />
      ) : (
        <WizardHint id={`${field}-hint`} error text={refused.message} />
      )}
      {folder.command !== undefined && (
        <Command command={folder.command} look="quiet" />
      )}
    </>
  );
}

function Repository(props: {
  readonly name: string;
  /** The name the runtime maps it under, with its forge where it says one. */
  readonly mapAs: string;
  /** Why a task could not work in it; undefined when it has a checkout. */
  readonly lacks: string | undefined;
}) {
  const { name, mapAs, lacks } = props;
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<readonly string[]>([]);
  if (lacks === undefined)
    return (
      <WizardRow
        name={name}
        note="has a checkout on this machine"
        on
        end={<WizardPill text="checkout found" />}
      >
        {notes.length > 0 && <WizardHint text={notes.join(" ")} />}
      </WizardRow>
    );
  return (
    <WizardRow
      name={name}
      note={whyNoCheckout(lacks, WHY)}
      on={false}
      end={
        <WizardLine aria-expanded={open} onClick={() => setOpen(!open)}>
          Choose folder…
        </WizardLine>
      }
    >
      {open && (
        <Folder
          name={name}
          mapAs={mapAs}
          onDone={(said) => {
            setNotes(said);
            setOpen(false);
          }}
        />
      )}
    </WizardRow>
  );
}

export function Repositories(props: {
  readonly factory: Factory;
  readonly narrow: boolean;
}) {
  const { factory, readiness } = props.factory;
  const { ask } = useServices();
  const { data: declared } = useQuery(repositoriesQuery(ask, factory.id));
  // Asked with the rows, so that a folder can be sent as soon as its field is open.
  usePerson();
  const name = useId();
  const about = useId();
  const avatar = useId();
  // The overview names a repository without its forge, and what lacks a checkout with it.
  const lackOf = (short: string) =>
    readiness.missingCheckouts.find(
      ({ repository }) =>
        repository === short || repository.endsWith(`:${short}`),
    );
  // The overview names every repository; until it has answered, those that lack a checkout are known.
  const all =
    declared ?? readiness.missingCheckouts.map((one) => one.repository);
  const mapped = all.filter((one) => lackOf(one) === undefined);
  return (
    <Wizard
      step={2}
      title="Set up your factory"
      lead="Tasks work in a checkout of each repository the factory declares. Give the folder of each on this machine; nothing signs in to a code host."
      exit={inside("/")}
      tone="set-up"
      pictureLabel="How the factory appears in the sidebar"
      narrow={props.narrow}
      picture={
        <>
          <PictureCaption text="How the factory appears in the sidebar" />
          <PictureSidebar
            name={factory.name}
            note={`${all.length === 1 ? "1 repository" : `${all.length} repositories`} · This machine`}
          />
          <PictureRepos
            names={mapped}
            none={
              all.length === 0
                ? "The factory declares no repository."
                : "No repository has a checkout yet, so a task has nowhere to work."
            }
          />
        </>
      }
      foot={
        <WizardFoot
          back={inside(SETUP)}
          skip={{ text: "Skip", to: inside("/") }}
        >
          <WizardGoLink to={inside(stepAddress(factory.id, "blueprint"))}>
            Continue
          </WizardGoLink>
        </WizardFoot>
      }
    >
      <WizardBody>
        <WizardBox>
          <WizardBoxHead
            tight
            icon="folder"
            tint="first"
            title="Repositories the factory works in"
            text={`Declared in factory.yaml · ${mapped.length} of ${all.length} with a checkout`}
            end={<WizardLine notBuilt>Add all</WizardLine>}
          />
          <WizardSearchOff text="Search repositories" />
          <WizardRows label="The factory's repositories">
            {all.map((one) => (
              <Repository
                key={one}
                name={one}
                mapAs={lackOf(one)?.repository ?? one}
                lacks={lackOf(one)?.reason}
              />
            ))}
          </WizardRows>
          <WizardRowsFoot>
            A repository is added in factory.yaml.{" "}
            <WizardTextButton notBuilt>Add a folder</WizardTextButton>
          </WizardRowsFoot>
        </WizardBox>
        <div>
          <WizardLabel text="Factory name" htmlFor={name} />
          <WizardInput
            id={name}
            value={factory.name}
            readOnly
            aria-describedby={`${name}-hint`}
          />
          <WizardHint
            id={`${name}-hint`}
            text="The name is the one in factory.yaml, and is changed there."
          />
        </div>
        <div>
          <WizardLabel
            text="Description"
            beside="from factory.yaml"
            htmlFor={about}
          />
          <WizardArea id={about} value={factory.description ?? ""} readOnly />
        </div>
        <div>
          <WizardLabel text="Avatar" id={avatar} />
          <WizardAvatarsOff labelledBy={avatar} />
        </div>
      </WizardBody>
    </Wizard>
  );
}
