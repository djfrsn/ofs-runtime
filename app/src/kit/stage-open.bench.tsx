import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  StageList,
  StageRow,
  StageWorkers,
  WorkedFor,
  WorkerLine,
} from "./stage-list.tsx";
import {
  GlanceLate,
  GlanceLine,
  GlanceTotals,
  StageGlance,
} from "./stage-open.tsx";

const glance = (late: "there" | "waiting" | "none") => (
  <StageGlance>
    <GlanceLine text="Ran on claude-code · opus · visit 1 of 4" />
    <GlanceLine
      mark="ok"
      code="npm test"
      text="passed after failing once · tried twice"
    />
    <GlanceLine mark="fail" code="npm audit" text="failed" />
    {late === "there" && (
      <GlanceLate>
        <GlanceLine
          mark="lock"
          text="1 request denied:"
          tail="bash: npm install @example/push-notifications"
        />
      </GlanceLate>
    )}
    {late === "waiting" && <GlanceLine waiting="Reading what was denied" />}
    {late === "none" && (
      <GlanceLate>
        <GlanceLine
          mark="lock"
          text="Denied requests are not kept by this server"
        />
      </GlanceLate>
    )}
    <GlanceTotals
      text="14 turns · 412k in / 38k out tokens · $0.61 · 2 commits"
      link="Open stage"
      to="#stage"
    />
  </StageGlance>
);

function Opens(props: { surface: string; open: boolean }) {
  const [open, setOpen] = useHeld(props.open);
  return (
    <StageList label={`A stage that opens, on ${props.surface}`}>
      <WorkedFor text="Worked for 21m 5s" to="#stage" />
      <StageRow name="implement" words="Completed in 21m 5s" end="done" />
      <StageWorkers
        text="Launched 1 worker"
        more={glance("there")}
        open={open}
        onOpenChange={setOpen}
      >
        <WorkerLine
          name="lifecycle-worker"
          text="Implement: toggle, flag and settings copy"
          end="done"
        />
      </StageWorkers>
      <StageRow name="review" words="Completed in 5m 40s" end="done" />
    </StageList>
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "closed",
    draw: (surface) => <Opens surface={surface} open={false} />,
  },
  { name: "open", draw: (surface) => <Opens surface={surface} open /> },
  { name: "open, the late line asked for", draw: () => glance("waiting") },
  { name: "open, the late line not kept", draw: () => glance("none") },
  {
    name: "long text",
    draw: () => (
      <StageGlance>
        <GlanceLine text={LONG} />
        <GlanceLine mark="fail" code={UNBROKEN} text={LONG} />
        <GlanceLate>
          <GlanceLine mark="lock" text="1 request denied:" tail={UNBROKEN} />
        </GlanceLate>
        <GlanceTotals text={LONG} link="Open stage" to="#stage" />
      </StageGlance>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "stage-open", title: "StageGlance", states: STATES },
];
