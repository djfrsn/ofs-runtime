/**
 * The last step (board Wiz4): whether this machine can run the factory now, check by check, and
 * the way to a first task. A person starts the runner here, with the frame's own button; its
 * command is shown beside it. The model choice of the design is not
 * built, and is drawn off; so is its Improvement switch, while experimental features are shown.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { overviewQuery } from "../data/reads.ts";
import { Command } from "../kit/command.tsx";
import {
  PictureNext,
  PictureSummary,
  type SummaryTerm,
  WizardChecks,
  WizardNote,
  WizardSwitchOff,
  WizardUnder,
  WizardUnderRow,
} from "../kit/wizard-parts.tsx";
import {
  Wizard,
  WizardBody,
  WizardBox,
  WizardBoxHead,
  WizardFoot,
  WizardGoLink,
  WizardHint,
  WizardLine,
  WizardOption,
  WizardOptions,
} from "../kit/wizard.tsx";
import type { PageId } from "../shell/address.ts";
import { type Shows, useShows } from "../shell/experimental.ts";
import { StartRunner } from "../shell/runner-acts.tsx";
import { useServices } from "../shell/services.ts";
import { readAgain } from "./acts.ts";
import { stepAddress } from "./address.ts";
import { ModelWords } from "../kit/agent-mark.tsx";
import { checksLine, checksOf, modelsOf, sizeOf, workersOf } from "./facts.ts";
import { type Factory, type Machine, repositoriesQuery } from "./reads.ts";

const inside = (path: string) => ({ kind: "inside", path }) as const;

const NOT_BUILT = "Not built yet";

function headOf(canRun: boolean, alive: boolean) {
  if (!canRun)
    return {
      title: "Not ready yet",
      lead: "This machine cannot run the factory's tasks yet. The checks below say what is missing; a task started now would wait or be refused.",
    };
  if (!alive)
    return {
      title: "Ready to run",
      lead: "This machine can run the factory. No runner is alive, so a task you start is queued until one is. Start one under the checks below.",
    };
  return {
    title: "Factory running!",
    lead: "A runner is alive on this machine and takes the factory's tasks as they are started.",
  };
}

function termsOf(
  machine: Machine,
  { blueprint }: Factory,
  repositories: readonly string[] | null | undefined,
  shows: Shows,
): SummaryTerm[] {
  /** The row of an experimental feature, while those are shown. */
  const none = (term: string, of: PageId): SummaryTerm[] =>
    shows(of) ? [{ term, value: NOT_BUILT, off: true }] : [];
  return [
    {
      term: "Repos",
      value:
        repositories == null || repositories.length === 0
          ? "none"
          : repositories.join(", "),
      mono: true,
    },
    {
      term: "Workers",
      value: blueprint === undefined ? "none" : workersOf(blueprint).join(", "),
      mono: true,
    },
    ...none("Scorers", "scorers"),
    {
      term: "Blueprint",
      value: blueprint === undefined ? "does not validate" : sizeOf(blueprint),
    },
    { term: "Models", value: <ModelWords text={modelsOf(machine)} /> },
    ...none("Improvement", "improvement"),
  ];
}

export function Ready(props: {
  readonly factory: Factory;
  readonly machine: Machine;
  readonly narrow: boolean;
}) {
  const { machine } = props;
  const { factory, readiness } = props.factory;
  const { ask } = useServices();
  const client = useQueryClient();
  const shows = useShows();
  const { data: repositories } = useQuery(repositoriesQuery(ask, factory.id));
  const overview = useQuery(overviewQuery(ask));
  const alive = machine.runner.alive;
  const checks = checksOf(machine, props.factory);
  const { title, lead } = headOf(readiness.canRun, alive);
  const id = encodeURIComponent(factory.id);
  const again = () => readAgain(client);
  return (
    <Wizard
      step={4}
      title={title}
      lead={lead}
      exit={inside("/")}
      tone="ready"
      pictureLabel="The factory on this machine"
      narrow={props.narrow}
      picture={
        <>
          <PictureSummary
            name={factory.name}
            note={
              readiness.canRun
                ? "Ready on this machine"
                : "Not ready on this machine"
            }
            runner={alive}
            terms={termsOf(machine, props.factory, repositories, shows)}
          />
          <PictureNext
            title="Next: start your first task"
            text="Say what you want done, and the factory takes it from there"
            to={inside(`/${id}/new-task`)}
          />
        </>
      }
      foot={
        <WizardFoot back={inside(stepAddress(factory.id, "blueprint"))}>
          <WizardGoLink to={inside(`/${id}/tasks`)}>
            Continue to your factory →
          </WizardGoLink>
        </WizardFoot>
      }
    >
      <WizardBody>
        <WizardOptions label="Model configuration" labelShown>
          <WizardOption
            icon="settings"
            tint="first"
            title="Higher-quality outputs"
            text="Slower and dearer. Stages use the stronger model by default."
            checked={false}
            notBuilt
          />
          <WizardOption
            icon="automations"
            tint="second"
            title="More cost-efficient"
            text="Faster and cheaper. Stages use the lighter model unless a worker names its own."
            checked={false}
            notBuilt
          />
        </WizardOptions>
        {shows("improvement") && (
          <WizardBox>
            <WizardBoxHead
              top
              icon="improvement"
              tint="third"
              title="Improvement"
              text={
                <>
                  Scorers read a sample of the tasks and propose changes, as
                  branches for you to approve.
                  <WizardNote text="It is not switched from here yet. Self-improvement, in the factory's pages, has what it proposes." />
                </>
              }
              end={<WizardSwitchOff label="Improvement" />}
            />
          </WizardBox>
        )}
        <WizardBox>
          <WizardBoxHead
            icon="workers"
            title="Test your local runner"
            text={checksLine(checks)}
            end={
              <WizardLine
                aria-busy={overview.isFetching || undefined}
                onClick={() => void again()}
              >
                Run again
              </WizardLine>
            }
          />
          <WizardChecks label="Checks of this machine" items={checks} />
          {!alive && (
            <WizardUnder>
              <WizardHint text="The runner is the process that runs tasks. Start it here, or in your terminal:" />
              <WizardUnderRow>
                <Command command="ofs start" look="quiet" />
                <StartRunner look="secondary" size="small" />
              </WizardUnderRow>
            </WizardUnder>
          )}
        </WizardBox>
      </WizardBody>
    </Wizard>
  );
}
