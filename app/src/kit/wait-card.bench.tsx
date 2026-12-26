import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { NowLine } from "./now.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";
import {
  WaitBar,
  WaitCard,
  WaitChip,
  WaitFoot,
  WaitLast,
  WaitLead,
  WaitNote,
  WaitOff,
  WaitOutcomes,
  WaitRuns,
  WaitTile,
  WaitTiles,
} from "./wait-card.tsx";

const runs = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    title: `Run ${at + 1} · exit 75 · retry`,
    fail: at === 4,
  }));

const foot = (
  <WaitFoot text="No agent is running. Waiting costs nothing.">
    <WaitOff look="quiet" text="Stop waiting…" about="end the waiting" />
    <WaitOff look="plain" text="Poll now" about="run the command now" />
  </WaitFoot>
);

const waits = (time: string) => (
  <NowLine
    words={{ tone: "wait", icon: "land", state: "Waiting to land", time }}
  />
);

const WAIT_CARD_STATES: readonly BenchState[] = [
  {
    name: "waiting, with a note",
    draw: (surface) => (
      <StageList label={`A wait, on ${surface}`}>
        <WaitCard name="land" chip="runtime · wait" state={waits("26m")}>
          <WaitLead note="landing: in the merge queue">
            Runs <code>node land.mjs</code> every 2m until it succeeds.
          </WaitLead>
          <WaitTiles>
            <WaitTile label="Next run in" value="1m 12s" />
            <WaitTile label="Times out in" value="1h 34m">
              <WaitBar
                label="Time used before the waiting ends"
                done={26}
                total={120}
              />
            </WaitTile>
            <WaitTile label="Runs so far" value="13" of="of 20" />
          </WaitTiles>
          <WaitRuns
            title="Runs"
            note="13 so far"
            label="13 runs in 26 minutes"
            runs={runs(13)}
            first="14:20"
            last="14:44"
            next="The next run is due at 14:46"
          />
          <WaitLast title="Last run · 48s ago">
            <WaitChip end="wait" text="exit 75 · retry" />
            <WaitChip end="done" text="exit 0" />
            <WaitChip end="fail" text="exit 1" />
            <WaitChip end="off" text="the checks it saw" />
          </WaitLast>
          <WaitOutcomes
            rows={[
              {
                when: "It succeeds",
                goes: (
                  <>
                    Go to <code>End</code>
                  </>
                ),
              },
              { when: "Each end", goes: "Where the task goes", off: true },
            ]}
          />
          <WaitNote>
            If the runner restarts, this wait goes on at the recorded time.
          </WaitNote>
          {foot}
        </WaitCard>
      </StageList>
    ),
  },
  {
    name: "waiting, with no limit and no run yet",
    draw: (surface) => (
      <StageList label={`A wait with no limit, on ${surface}`}>
        <WaitCard
          name="wait-for-build"
          chip="runtime · wait"
          state={waits("9s")}
        >
          <WaitLead>
            Runs <code>build-ready</code> every 30s until it succeeds.
          </WaitLead>
          <WaitTiles>
            <WaitTile label="Next run in" value="now" />
            <WaitTile label="Times out in" value="No limit" />
            <WaitTile label="Runs so far" value="0" />
          </WaitTiles>
          <WaitRuns
            title="Runs"
            note="none so far"
            label="No run yet"
            runs={[]}
            next="The next run is due now"
          />
          {foot}
        </WaitCard>
      </StageList>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`A wait with long text, on ${surface}`}>
        <WaitCard name={UNBROKEN} chip="runtime · wait" state={waits("1h 34m")}>
          <WaitLead note={LONG}>
            Runs <code>{UNBROKEN}</code> every 2m until it succeeds.
          </WaitLead>
          <WaitTiles>
            <WaitTile label="Next run in" value="4m 59s" />
            <WaitTile label="Times out in" value="26m" />
            <WaitTile label="Runs so far" value="40" of="of 400" />
          </WaitTiles>
          <WaitRuns
            title="Runs"
            note="40 so far · the last 30 are drawn"
            label="40 runs"
            runs={runs(30)}
            first="14:20"
            last="15:44"
            next="The next run is due at 15:49"
          />
          <WaitLast title="Last run · 1m ago">
            <WaitChip end="wait" text={UNBROKEN} />
          </WaitLast>
          <WaitNote>{LONG}</WaitNote>
          {foot}
        </WaitCard>
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "wait-card", title: "Wait card", states: WAIT_CARD_STATES },
];
