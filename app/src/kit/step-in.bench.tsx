import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { PlainPill } from "./record.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";
import {
  StepInFound,
  StepInLine,
  StepInText,
  StepInWords,
} from "./step-in.tsx";

const SAM = { kind: "person", words: "sam" } as const;
const BOT = { kind: "delegate", words: "foreman-bot for sam" } as const;
const FACTORY = { kind: "runtime", words: "the factory" } as const;

const STEP_IN_STATES: readonly BenchState[] = [
  {
    name: "each kind",
    draw: (surface) => (
      <StageList label={`Step-ins, on ${surface}`}>
        <StepInLine
          icon="hand"
          title="Took the work over"
          who={SAM}
          when="3h ago"
          at="15 Jan 2026"
        >
          <StepInText>
            Moved it to <code>sam/search-index</code>.
          </StepInText>
        </StepInLine>
        <StepInLine icon="send" title="Pushed" who={SAM} when="2h ago">
          <StepInWords text="Two commits for the last check." />
        </StepInLine>
        <StepInLine icon="merge" title="Merged it" who={SAM} when="2h ago" />
        <StepInLine icon="again" title="Reran" who={BOT} when="1h ago" />
        <StepInLine
          icon="cross"
          title="Cancelled"
          who={{ kind: "agent", words: "an agent" }}
          when="now"
        />
      </StageList>
    ),
  },
  {
    name: "a note",
    draw: (surface) => (
      <StageList label={`A note, on ${surface}`}>
        <StepInLine icon="edit" title="Note" who={SAM} when="4m ago">
          <StepInWords note text="Tried it by hand too: the index is whole." />
        </StepInLine>
      </StageList>
    ),
  },
  {
    name: "settled, and found",
    draw: (surface) => (
      <StageList label={`Settled, on ${surface}`}>
        <StepInLine
          icon="check"
          title="Marked resolved"
          pill={<PlainPill icon="check" text="Resolved ·" code="c41a9b2" />}
          who={SAM}
          when="2m ago"
        >
          <StepInWords text="Fixed by hand." />
        </StepInLine>
        <StepInLine
          icon="find"
          title="Found the work on main"
          good
          who={FACTORY}
          when="1m ago"
        >
          <StepInText>
            Merging the branch into <code>main</code> would change nothing.
          </StepInText>
          <StepInFound
            what={
              <>
                Merge <code>ofs/t-1</code> into <code>main</code>
              </>
            }
            result="0 files change"
            about={
              <>
                Checked against <code>4b7d210</code>
              </>
            }
          />
        </StepInLine>
      </StageList>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`Long step-ins, on ${surface}`}>
        <StepInLine
          icon="edit"
          title={UNBROKEN}
          who={{ kind: "person", words: UNBROKEN }}
          when="2m ago"
        >
          <StepInWords note text={`${LONG}\n`.repeat(14)} />
          <StepInFound what={UNBROKEN} result="0 files change" about={LONG} />
        </StepInLine>
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "step-in", title: "Step-in", order: 398, states: STEP_IN_STATES },
];
