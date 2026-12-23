import {
  type BenchState,
  touched,
  type BenchSection,
} from "../workbench/bench.tsx";
import { NotBuiltYet } from "./button.tsx";
import { IconField } from "./icon-field.tsx";
import {
  CanvasPaper,
  FieldCard,
  Finding,
  Fold,
  FoldLater,
  Inspector,
  PanelNote,
  PickRow,
  StageTile,
  Written,
} from "./inspector.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const nothing = () => {};

const Panel = (props: {
  readonly on: string;
  readonly title?: string;
  readonly back?: boolean;
}) => (
  <div className="bench-stage" data-size="large">
    <Inspector
      label={`About ${props.back === true ? "a gate" : (props.title ?? "a stage")}, on the ${props.on}`}
      shows="triage"
      title={props.title ?? "triage"}
      sub={`Orchestrated by ${props.title ?? "task-worker"}`}
      tile={<StageTile icon="triage" hue="triage" />}
      back={
        props.back === true
          ? { label: "triage › scoping", onClick: nothing }
          : undefined
      }
      onClose={nothing}
    >
      <PanelNote>Everything below is read from the factory's files.</PanelNote>
      <FieldCard label="Worker">task-worker</FieldCard>
      <Fold title="Transitions" count={2} open>
        <PickRow
          icon="transition"
          name="triage → spec"
          note="1 of 2 · The scope is clear."
          tag="Viewing"
          current
          onPick={nothing}
        />
        <PickRow
          icon="transition"
          name={props.title ?? "triage → end"}
          note={props.title === undefined ? "2 of 2 · no condition" : LONG}
          onPick={nothing}
        />
      </Fold>
      <Fold title="Prompt">
        <Written>Read the request and decide its scope.</Written>
      </Fold>
      <FoldLater title="Entry conditions" />
    </Inspector>
  </div>
);

const ROWS = () => (
  <>
    <PickRow icon="start" hue="neutral" name="start" onPick={nothing} />
    <PickRow icon="stage" hue="neutral" name="work" leads onPick={nothing} />
    <PickRow
      icon="triage"
      hue="triage"
      name="triage"
      depth={1}
      onPick={nothing}
    />
    <PickRow icon="spec" hue="spec" name="spec" depth={1} onPick={nothing} />
    <PickRow
      icon="implement"
      hue="implement"
      name="implement"
      depth={1}
      onPick={nothing}
    />
    <PickRow
      icon="security"
      hue="security"
      name="security-check"
      depth={1}
      onPick={nothing}
    />
    <PickRow
      icon="tasks"
      name="A task, as a link"
      note="Running · at implement"
      href="/storefront/tasks/t-1"
    />
    <PickRow icon="check" name="unit-tests" note="npm test · at most 600 s" />
  </>
);

const INSPECTOR_STATES: readonly BenchState[] = [
  { name: "panel", draw: (on) => <Panel on={on} /> },
  {
    name: "panel of what is inside another",
    draw: (on) => <Panel on={on} back />,
  },
  {
    name: "panel, long text",
    draw: (on) => <Panel on={on} title={UNBROKEN} />,
  },
  ...touched("rows", ROWS),
  ...touched("list", () => (
    <Fold title="Stages" count={11}>
      <PickRow icon="stage" name="research" onPick={nothing} />
    </Fold>
  )),
  {
    name: "list, not built yet",
    draw: () => <FoldLater title="Permissions" />,
  },
  {
    name: "tiles",
    draw: () => (
      <>
        <StageTile icon="stage" /> <StageTile icon="triage" hue="triage" />{" "}
        <StageTile icon="spec" hue="spec" />{" "}
        <StageTile icon="implement" hue="implement" />{" "}
        <StageTile icon="security" hue="security" />{" "}
        <StageTile icon="gate" small />
      </>
    ),
  },
  {
    name: "tiles, in a tint a factory chose",
    draw: () => (
      <>
        <StageTile icon="map" hue="tile-teal" />{" "}
        <StageTile icon="code" hue="tile-sand" />{" "}
        <StageTile icon="search" hue="tile-plum" />{" "}
        <StageTile icon="factory" hue="tile-slate" />{" "}
        <StageTile icon="worker" hue="tile-blue" />{" "}
        <StageTile icon="benchmarks" hue="tile-rose" />
        <PickRow icon="map" hue="tile-teal" name="survey" onPick={nothing} />
        <PickRow icon="code" hue="tile-sand" name="draft" onPick={nothing} />
        <PickRow
          icon="search"
          hue="tile-plum"
          name="research"
          onPick={nothing}
        />
        <PickRow
          icon="factory"
          hue="tile-slate"
          name="assemble"
          onPick={nothing}
        />
        <PickRow
          icon="worker"
          hue="tile-blue"
          name="hand-over"
          onPick={nothing}
        />
        <PickRow
          icon="benchmarks"
          hue="tile-rose"
          name="grade"
          onPick={nothing}
        />
      </>
    ),
  },
  {
    name: "the icon, as a field",
    draw: () => (
      <IconField
        icon="map"
        hue="tile-teal"
        name="map · teal"
        note="Chosen in the factory's file"
        action={<NotBuiltYet text="Change" about="the icon of survey" />}
      />
    ),
  },
  {
    name: "the icon, as a field, long text",
    draw: () => (
      <IconField
        icon="stage"
        hue="neutral"
        name={UNBROKEN}
        note={LONG}
        action={<NotBuiltYet text="Change" about="the icon" />}
      />
    ),
  },
  {
    name: "findings",
    draw: () => (
      <>
        <Finding
          grave
          code="blueprint.transition.unknown-stage"
          message="The stage review has a transition to the stage polish, which the blueprint does not have."
          where="factory.yaml /blueprint/stages/review/to/0"
        />
        <Finding grave={false} code={UNBROKEN} message={LONG} />
      </>
    ),
  },
  {
    name: "written text, and its source",
    draw: () => (
      <>
        <Written>{LONG}</Written>
        <Written source>{`# Triage\n\n${LONG}`}</Written>
      </>
    ),
  },
  {
    name: "paper on the canvas",
    draw: () => (
      <CanvasPaper>
        <PanelNote>{LONG}</PanelNote>
      </CanvasPaper>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "inspector",
    title: "Inspector",
    order: 490,
    states: INSPECTOR_STATES,
    on: ["card", "canvas"],
  },
];
