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
import { shell, useCheckout, usePerson } from "./acts.ts";
import { SETUP, stepAddress } from "./address.ts";
import { type Factory, repositoriesQuery } from "./reads.ts";

const inside = (path: string) => ({ kind: "inside", path }) as const;

const WHY = {
  unmapped: "no checkout on this machine",
  gone: "the folder of its checkout is gone",
} as const;

function Repository(props: {
  readonly name: string;
  /** The name the runtime maps it under, with its forge where it says one. */
  readonly mapAs: string;
  /** Why a task could not work in it; undefined when it has a checkout. */
  readonly lacks: string | undefined;
  readonly person: true | string | undefined;
}) {
  const { name, mapAs, lacks, person } = props;
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState("");
  const [notes, setNotes] = useState<readonly string[]>([]);
  const field = useId();
  const typed = path.trim();
  const { sending, refused, send } = useCheckout((said) => {
    setNotes(said.notes);
    setOpen(false);
  });
  const command = shell([
    "ofs",
    "checkout",
    mapAs,
    typed === "" ? "<folder>" : typed,
  ]);
  const mapped = lacks === undefined;
  return (
    <WizardRow
      name={name}
      note={
        mapped
          ? "has a checkout on this machine"
          : (WHY[lacks as keyof typeof WHY] ?? lacks)
      }
      on={mapped}
      end={
        mapped ? (
          <WizardPill text="checkout found" />
        ) : (
          <WizardLine aria-expanded={open} onClick={() => setOpen(!open)}>
            Choose folder…
          </WizardLine>
        )
      }
    >
      {mapped
        ? notes.length > 0 && <WizardHint text={notes.join(" ")} />
        : open && (
            <>
              <WizardFixLine
                field={
                  <WizardInput
                    id={field}
                    mono
                    value={path}
                    placeholder="~/code/my-app"
                    aria-label={`The folder of the checkout of ${name}`}
                    aria-describedby={`${field}-hint`}
                    aria-invalid={refused !== undefined}
                    onChange={(event) => setPath(event.target.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        person === true &&
                        typed !== ""
                      )
                        send({ repository: mapAs, path: typed });
                    }}
                  />
                }
              >
                <WizardLine
                  aria-disabled={
                    person !== true || typed === "" || sending || undefined
                  }
                  onClick={() => {
                    if (person === true && typed !== "")
                      send({ repository: mapAs, path: typed });
                  }}
                >
                  {sending ? "Checking" : "Use folder"}
                </WizardLine>
              </WizardFixLine>
              {refused === undefined ? (
                <WizardHint
                  id={`${field}-hint`}
                  text={
                    typeof person === "string"
                      ? `${person} In your terminal:`
                      : "A clone of the repository, written whole: from / or from ~. Tasks work in worktrees of it."
                  }
                />
              ) : (
                <WizardHint id={`${field}-hint`} error text={refused.message} />
              )}
              {(typeof person === "string" || refused !== undefined) && (
                <Command command={refused?.command ?? command} look="quiet" />
              )}
            </>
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
  const person = usePerson();
  const { data: declared } = useQuery(repositoriesQuery(ask, factory.id));
  const name = useId();
  const about = useId();
  const avatar = useId();
  // The overview names a repository without its forge, and what lacks a checkout with it.
  const lackOf = (name: string) =>
    readiness.missingCheckouts.find(
      ({ repository }) =>
        repository === name || repository.endsWith(`:${name}`),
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
                person={person}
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
