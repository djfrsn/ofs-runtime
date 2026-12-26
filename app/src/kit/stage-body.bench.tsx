import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Link } from "./link.tsx";
import { ELSEWHERE, LONG, UNBROKEN } from "./samples.ts";
import {
  RuntimeRow,
  SentBack,
  StageAside,
  StageLog,
  StageNote,
  StageStep,
  StageSteps,
  StepLine,
  StepMore,
  StepOff,
  StepRun,
} from "./stage-body.tsx";
import { StageList } from "./stage-list.tsx";

/** The number of the pull request, as it is said. */
const PULL = `#${132}`;

/** In the page a press closes the stage; here the row stays, to be looked at. */
const nothing = () => undefined;

const STAGE_BODY_STATES: readonly BenchState[] = [
  {
    name: "a delivery",
    draw: (surface) => (
      <StageList label={`A delivery, on ${surface}`}>
        <RuntimeRow
          name="deliver"
          tile="deliver"
          words="Completed in 44s"
          end="done"
        />
        <StageSteps label={`The steps of the delivery, on ${surface}`}>
          <StageStep
            end="done"
            title={
              <>
                Update from <code>main</code>
              </>
            }
            took="38s"
          >
            <StepLine>
              Fetched <code>main</code> @ <code>b0b4634</code> and merged it
              into <code>ofs/t-1</code>.
            </StepLine>
          </StageStep>
          <StageStep
            end="done"
            title={
              <>
                Push <code>ofs/t-1</code>
              </>
            }
          >
            <StepLine>Pushed to the task's own branch</StepLine>
          </StageStep>
          <StageStep
            end="done"
            title={
              <>
                Open pull request <b>{PULL}</b>
              </>
            }
          >
            <StepLine>2 artifacts published</StepLine>
          </StageStep>
        </StageSteps>
      </StageList>
    ),
  },
  {
    name: "a conflict that was sent back",
    draw: (surface) => (
      <StageList label={`A conflict, on ${surface}`}>
        <RuntimeRow
          name="deliver"
          tile="update"
          words={
            <>
              Update from <code>main</code> · conflict
            </>
          }
          end="fail"
        />
        <StageSteps label={`The steps of the update, on ${surface}`}>
          <StageStep
            end="done"
            title={
              <>
                Fetch <code>main</code>
              </>
            }
          >
            <StepLine>
              now @ <code>e41c09a</code>
            </StepLine>
          </StageStep>
          <StageStep
            end="fail"
            title={
              <>
                Merge <code>main</code> into <code>ofs/t-1</code>
              </>
            }
            took="1s"
          >
            <StepLine>
              Conflict in 2 files: <code>src/tree.ts</code>,{" "}
              <code>src/layout.ts</code>
            </StepLine>
          </StageStep>
        </StageSteps>
        <StageAside label="Conflicted with">
          <StepOff
            look="pill"
            text="Not stored"
            about="the change it conflicted with"
          />
        </StageAside>
        <SentBack
          title={
            <>
              Sent back to <code>implement-worker</code> at implement
            </>
          }
          text="In its own conversation, with the conflicting files named."
          files={["src/tree.ts", "src/layout.ts"]}
          more={3}
        />
      </StageList>
    ),
  },
  {
    name: "a command, and one that waits",
    draw: (surface) => (
      <StageList label={`Commands, on ${surface}`}>
        <RuntimeRow
          name="unit-tests"
          tile="command"
          words="exit 0 · 38s"
          end="done"
        />
        <StageLog
          way={<Link small text="Log" to={ELSEWHERE} />}
          text="· 38s · stays in the log, no agent sees it"
        />
        <RuntimeRow
          name="wait-for-review"
          tile="wait"
          words="Succeeded after 35m"
          end="done"
        />
        <StageSteps label={`The runs, on ${surface}`}>
          <StageStep
            end="done"
            title={
              <>
                Ran <code>review-state</code> 3 times
              </>
            }
            took="35m"
          >
            <StepLine>Every 5m · succeeded on run 3</StepLine>
            <StepMore text="Show 3 runs">
              <StepRun name="Run 1" text="exit 75 · retry · 2s" />
              <StepRun name="Run 2" text="exit 1 · fail · 2s" fail />
              <StepRun name="Run 3" text="exit 0 · success · 1s" />
            </StepMore>
          </StageStep>
          <StageStep end="live" title="Waiting to run again" took="live">
            <StepLine>
              Every 5m · <b>run 4</b> · next in 3m
            </StepLine>
          </StageStep>
          <StageStep end="skip" title="Not reached" />
        </StageSteps>
        <StageLog
          way={<StepOff text="Log" about="the output of the command" />}
          text="· not kept"
        />
        <StageNote icon="cross" fail>
          The command did not merge the pull request: <b>ship</b> is open again.
        </StageNote>
      </StageList>
    ),
  },
  {
    name: "a stage that was opened",
    draw: (surface) => (
      <StageList label={`An opened stage, on ${surface}`}>
        <RuntimeRow
          name="deliver"
          tile="deliver"
          words="Completed in 44s"
          end="done"
          fold={{ open: true, onPress: nothing }}
          talk="#stage"
        />
      </StageList>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`Long text, on ${surface}`}>
        <RuntimeRow name={UNBROKEN} tile="deliver" words={LONG} end="run" />
        <StageSteps label={`Long steps, on ${surface}`}>
          <StageStep end="fail" title={LONG} took="1h 2m">
            <StepLine>{UNBROKEN}</StepLine>
          </StageStep>
        </StageSteps>
        <SentBack title={LONG} text={UNBROKEN} files={[UNBROKEN]} />
        <StageNote icon="info">{UNBROKEN}</StageNote>
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "stage-body",
    title: "Stage body",
    states: STAGE_BODY_STATES,
  },
];
