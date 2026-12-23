/**
 * The first step (board Wiz1): a factory is registered from the folder that holds its
 * `factory.yaml`. The page cannot look into this machine's folders, so the folder is typed, and
 * the server says what it found there. The right half says what is known before that: the agents
 * of this machine, and how many factories it has.
 */
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { overviewQuery } from "../data/reads.ts";
import { Command } from "../kit/command.tsx";
import { Icon } from "../kit/icon.tsx";
import {
  PictureChip,
  PictureFile,
  PictureSpots,
} from "../kit/wizard-parts.tsx";
import {
  Wizard,
  WizardBody,
  WizardBox,
  WizardFoot,
  WizardGo,
  WizardHint,
  WizardInput,
  WizardLabel,
  WizardOption,
  WizardOptions,
  WizardStack,
  WizardTextButton,
} from "../kit/wizard.tsx";
import { useServices } from "../shell/services.ts";
import { shell, usePerson, useRegister } from "./acts.ts";
import { stepAddress } from "./address.ts";
import { agentLines } from "./facts.ts";
import { machineQuery } from "./reads.ts";

const HOME = { kind: "inside", path: "/" } as const;

const HINT =
  "The folder that holds factory.yaml, written whole: from / or from ~. The control room cannot look into this machine's folders.";

function Picture() {
  const { ask } = useServices();
  const { data: machine } = useQuery(machineQuery(ask));
  const { data: overview } = useQuery(overviewQuery(ask));
  const registered =
    overview === undefined
      ? undefined
      : overview.factories.length + overview.problems.length;
  return (
    <>
      <PictureSpots />
      {machine !== undefined && (
        <PictureFile
          icon="workers"
          name="Agents on this machine"
          tag={`ofs ${machine.runtime.version}`}
          lines={agentLines(machine)}
          under="One signed-in agent is enough; ofs doctor checks it."
        />
      )}
      {registered !== undefined && (
        <PictureChip
          text="Registered on this machine"
          value={
            registered === 0
              ? "no factory yet"
              : registered === 1
                ? "1 factory"
                : `${registered} factories`
          }
          state={registered === 0 ? "warn" : "ok"}
        />
      )}
    </>
  );
}

export function Create(props: { readonly narrow: boolean }) {
  const { addresses } = useServices();
  const person = usePerson();
  const [path, setPath] = useState("");
  const field = useId();
  const typed = path.trim();
  const { sending, refused, send } = useRegister(({ factory }) =>
    addresses.go(stepAddress(factory.id, "repositories")),
  );
  const may = person?.may === true;
  const command = shell(["ofs", "register", typed === "" ? "<folder>" : typed]);
  return (
    <Wizard
      step={1}
      title="Create a factory"
      lead="A factory makes your repositories a place where agents do work for you. It is defined by a factory.yaml in a repository, and all of it runs on this machine."
      exit={HOME}
      tone="create"
      pictureLabel="This machine"
      picture={<Picture />}
      narrow={props.narrow}
      foot={
        <WizardFoot skip={{ text: "Skip setup", to: HOME }}>
          <WizardGo
            off={!may || typed === "" || sending}
            aria-busy={sending || undefined}
            onClick={() => send({ path: typed })}
          >
            {sending ? "Registering" : "Continue"}
          </WizardGo>
        </WizardFoot>
      }
    >
      <WizardBody gap="snug">
        <WizardOptions label="How to create the factory">
          <WizardOption
            icon="stage"
            tint="first"
            title="Create from scratch"
            text="Start from a default blueprint, then edit factory.yaml in your repository."
            checked={false}
            notBuilt
          />
          <WizardOption
            icon="file"
            tint="second"
            title="Link an existing factory definition"
            text="Register the factory.yaml and worker files of a repository on this machine. The repository stays where the factory is defined."
            checked
          />
        </WizardOptions>
        <WizardBox pad>
          <WizardStack>
            <div>
              <WizardLabel text="The factory's folder" htmlFor={field} />
              <WizardInput
                id={field}
                mono
                value={path}
                placeholder="~/code/my-app/factory"
                aria-describedby={`${field}-hint`}
                aria-invalid={refused !== undefined}
                onChange={(event) => setPath(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && may && typed !== "")
                    send({ path: typed });
                }}
              />
              {refused === undefined ? (
                <WizardHint id={`${field}-hint`} text={HINT} />
              ) : (
                <WizardHint
                  id={`${field}-hint`}
                  error
                  text={refused.message}
                  problems={refused.problems}
                />
              )}
            </div>
            {person?.may === false && (
              <WizardHint text={`${person.reason} In your terminal:`} />
            )}
            {(person?.may === false || refused !== undefined) && (
              <Command command={refused?.command ?? command} look="quiet" />
            )}
            <WizardTextButton notBuilt>
              <Icon name="search" />
              Find factory definitions on this machine
            </WizardTextButton>
          </WizardStack>
        </WizardBox>
      </WizardBody>
    </Wizard>
  );
}
