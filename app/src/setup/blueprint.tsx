/**
 * The third step (board Wiz3): what the words of a blueprint mean, and the factory's own
 * blueprint drawn small beside them, from its files.
 */
import { Icon } from "../kit/icon.tsx";
import {
  type LegendItem,
  PictureFlow,
  WizardLegend,
} from "../kit/wizard-parts.tsx";
import {
  Wizard,
  WizardBody,
  WizardFact,
  WizardFoot,
  WizardGoLink,
  WizardIconLink,
  WizardLine,
} from "../kit/wizard.tsx";
import { stepAddress } from "./address.ts";
import { flowOf, sizeOf } from "./facts.ts";
import type { Factory } from "./reads.ts";

const inside = (path: string) => ({ kind: "inside", path }) as const;

const WORDS: readonly LegendItem[] = [
  {
    icon: "stage",
    tint: "first",
    title: "Stages",
    text: "One phase of the work, with its own prompt, worker, inputs and outputs.",
  },
  {
    icon: "blueprint",
    tint: "second",
    title: "Groups",
    text: "A stage may hold others. Its worker runs the stages inside it.",
  },
  {
    icon: "outside",
    tint: "third",
    title: "Transitions",
    text: "The rules that move a task on to the next stage, or back to an earlier one.",
  },
  {
    icon: "gate",
    tint: "fourth",
    title: "Human gates",
    text: "A task stops there until you answer. An open gate shows in the Inbox.",
  },
];

export function Blueprint(props: {
  readonly factory: Factory;
  readonly narrow: boolean;
}) {
  const { factory, blueprint } = props.factory;
  const page = `/${encodeURIComponent(factory.id)}/blueprint`;
  return (
    <Wizard
      step={3}
      title="Meet your factory's blueprint"
      lead="The blueprint is the way work takes through your factory, from top to bottom: stages do the work, transitions lead it on, and gates wait for you."
      exit={inside("/")}
      tone="canvas"
      pictureLabel="The factory's blueprint"
      narrow={props.narrow}
      picture={
        blueprint !== undefined && (
          <PictureFlow
            label={`The blueprint of ${factory.name}, from Start to End`}
            stages={flowOf(blueprint)}
          />
        )
      }
      foot={
        <WizardFoot
          back={inside(stepAddress(factory.id, "repositories"))}
          skip={{ text: "Skip", to: inside("/") }}
        >
          <WizardGoLink to={inside(stepAddress(factory.id, "ready"))}>
            Continue
          </WizardGoLink>
        </WizardFoot>
      }
    >
      <WizardBody>
        <WizardLegend items={WORDS} />
        <WizardFact
          icon="stage"
          tint="first"
          title="The blueprint of this factory"
          beside={factory.name}
          text={
            blueprint === undefined
              ? "Its files do not validate, so there is no blueprint to draw. The Blueprint page says what is wrong."
              : `${sizeOf(blueprint)}. It is changed in factory.yaml.`
          }
          end={
            <WizardIconLink
              to={inside(page)}
              label="Open the Blueprint page"
              icon="outside"
            />
          }
        />
        <WizardLine notBuilt start>
          <Icon name="play" />
          Replay the tour
        </WizardLine>
      </WizardBody>
    </Wizard>
  );
}
