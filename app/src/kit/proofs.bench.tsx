import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  IntegrityCard,
  IntegrityDifference,
  IntegrityFoot,
} from "./integrity.tsx";
import {
  DecisionRow,
  EvidenceSection,
  ProofFile,
  ProofFlag,
  ProofLine,
  ProofOff,
  ProofRow,
  ProofRun,
  ProofRuns,
  ProofsCard,
  ProofsWay,
  ProofText,
} from "./proofs.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const runs = (
  <ProofRuns>
    <ProofRun
      tone="fail"
      word="Fails"
      at="at base"
      commit="7f3e21a"
      took="38 ms"
    />
    <ProofRun tone="ok" word="Passes" at="at" commit="91bd0c4" took="41 ms" />
  </ProofRuns>
);

type Listed = Parameters<typeof IntegrityFoot>[0]["children"];

const foot = (count: string, children: Listed) => (
  <IntegrityFoot label="Last check:" count={count} command="ofs verify">
    {children}
  </IntegrityFoot>
);

const PROOFS_STATES: readonly BenchState[] = [
  {
    name: "proofs: runs, their output, a flag and a file",
    draw: (surface) => (
      <EvidenceSection
        title={`Proofs, on ${surface}`}
        note="2 test proofs · 1 screenshot · 3 of 3 criteria proven"
      >
        <ProofsCard
          label="The proofs"
          lead={{
            title: "Red → green",
            text: "each test failed before the change and passes after it",
          }}
        >
          <ProofRow
            id="AC1"
            criterion="A search finds each note of the night."
            name="test · npx vitest run nightly.test.ts"
          >
            {runs}
            <ProofText
              label="base · npx vitest run nightly.test.ts"
              text={" FAIL  nightly.test.ts\n<b>not markup</b>"}
              note="This is the beginning. The whole text is in the task's log."
            />
          </ProofRow>
          <ProofRow
            id="AC2"
            criterion="The index of the day before answers."
            name="test · npx vitest run fallback.test.ts"
          >
            {runs}
            <ProofFlag
              title="Test file changed after the proof · flagged, not failed"
              action={<ProofOff text="View change" about="what changed" />}
            >
              <code>test/fallback.test.ts</code> was modified after the base
              commit <code>7f3e21a</code>.
            </ProofFlag>
          </ProofRow>
          <ProofRow
            id="AC3"
            criterion="No search is refused."
            name="screenshot"
            icon="eye"
          >
            <ProofFile
              kind="Screenshot"
              mediaType="image/png"
              path="AC3/search-1440x900.png"
              name="search-1440x900.png"
              facts="1440×900 · 47 KB · image/png"
            >
              <ProofOff text="Open full size" about="the screenshot" />
            </ProofFile>
          </ProofRow>
        </ProofsCard>
        <ProofsWay
          text="Open the evidence sheet"
          href="/workbench"
          note="One page with every proof and the pictures that were kept."
        />
      </EvidenceSection>
    ),
  },
  {
    name: "proofs that did not pass",
    draw: (surface) => (
      <EvidenceSection title={`Proofs, on ${surface}`}>
        <ProofsCard label="The proofs">
          <ProofRow
            id="AC1"
            criterion="A search finds each note of the night."
            name="test · npx vitest run nightly.test.ts"
          >
            <ProofLine tone="fail" pill="Failed">
              The test passes at the base too.
            </ProofLine>
          </ProofRow>
          <ProofRow
            id="AC2"
            criterion="The index of the day before answers."
            name="metric"
          >
            <ProofLine tone="warn" pill="Not proven">
              No run reported the metric.
            </ProofLine>
          </ProofRow>
          <ProofRow
            id="AC3"
            criterion="No search is refused."
            name="human"
            icon="person"
          >
            <ProofLine tone="warn" pill="Needs a person">
              A person looks at the swap.
            </ProofLine>
          </ProofRow>
          <ProofRow
            id="AC4"
            criterion="The job writes how long it took."
            name="command"
          >
            <ProofLine pill="Not collected yet">
              The runtime has collected nothing for it under the plan.
            </ProofLine>
          </ProofRow>
        </ProofsCard>
        <ProofLine tone="warn" pill="Not in the plan">
          The plan proves nothing for “The old index is deleted.”.
        </ProofLine>
      </EvidenceSection>
    ),
  },
  {
    name: "decisions",
    draw: (surface) => (
      <EvidenceSection
        title={`Decisions, on ${surface}`}
        note="2 recorded · 1 in force"
      >
        <ProofsCard label="The decisions">
          <DecisionRow
            id="D1"
            chosen="Keep the old index until the new one is whole."
            replaced
            facts={[
              { label: "Unclear", value: "Whether the old index is kept." },
              { label: "Alternative", value: "Build in place." },
              { label: "Where", value: "src/index/swap.ts:20", mono: true },
              { label: "Recorded at", value: "implement, visit 1" },
              { label: "Replaced by", value: "D2", mono: true },
            ]}
          />
          <DecisionRow
            id="D2"
            chosen="Keep the old index for a day after the swap as well."
            facts={[
              { label: "Unclear", value: "Whether the old index is kept." },
              { label: "Alternative", value: "Delete it with the swap." },
              { label: "Named at", value: "gate ship" },
            ]}
          />
        </ProofsCard>
      </EvidenceSection>
    ),
  },
  {
    name: "integrity: matches, differs, and no answer",
    draw: (surface) => (
      <EvidenceSection title={`Integrity, on ${surface}`}>
        <IntegrityCard
          tone="ok"
          title="Log verified"
          pill="Matches"
          text="412 events · the state rebuilt from the log matches what the runtime reads · checked 2m ago"
          action={<ProofOff text="Verify again" about="the comparison" />}
        >
          {foot("0 differences", "Nothing differs.")}
        </IntegrityCard>
        <IntegrityCard
          tone="fail"
          title="Log differs"
          pill="Differs"
          text="412 events · the state rebuilt from the log is not what the runtime reads · checked just now"
        >
          {foot(
            "2 differences",
            <ul>
              <IntegrityDifference
                kind="status"
                text="the log says completed, the table says running"
              />
              <IntegrityDifference
                kind="visits"
                text="review: 2 in the log, 1 in the table"
              />
            </ul>,
          )}
        </IntegrityCard>
        <IntegrityCard
          tone="plain"
          title="This server does not compare"
          text="The control room's server has no way to rebuild the state from the task's log."
        >
          {foot("none", "Nothing was compared.")}
        </IntegrityCard>
      </EvidenceSection>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <EvidenceSection title={`${LONG}, on ${surface}`} note={LONG}>
        <ProofsCard label="The proofs" lead={{ title: UNBROKEN, text: LONG }}>
          <ProofRow id={UNBROKEN} criterion={LONG} name={`${UNBROKEN} ${LONG}`}>
            <ProofRuns>
              <ProofRun
                tone="fail"
                word="Timed out"
                at={`${UNBROKEN} at`}
                commit={UNBROKEN}
                took="1h 12m"
              />
              <ProofRun
                tone="ok"
                word="Passes"
                at="at"
                commit="91bd0c4"
                took="2s"
              />
            </ProofRuns>
            <ProofText label={UNBROKEN} text={`${UNBROKEN}\n${LONG}`} />
            <ProofLine tone="fail" pill="Failed">
              {LONG} {UNBROKEN}
            </ProofLine>
            <ProofFlag
              title={LONG}
              action={<ProofOff text="View change" about="what changed" />}
            >
              <code>{UNBROKEN}</code> {LONG}
            </ProofFlag>
            <ProofFile
              kind="File"
              mediaType={UNBROKEN}
              path={UNBROKEN}
              name={UNBROKEN}
              facts={LONG}
            />
          </ProofRow>
          <DecisionRow
            id={UNBROKEN}
            chosen={LONG}
            facts={[
              { label: "Unclear", value: LONG },
              { label: "Where", value: UNBROKEN, mono: true },
            ]}
          />
        </ProofsCard>
        <IntegrityCard tone="fail" title={LONG} pill="Differs" text={LONG}>
          {foot(
            UNBROKEN,
            <ul>
              <IntegrityDifference kind={UNBROKEN} text={LONG} />
            </ul>,
          )}
        </IntegrityCard>
      </EvidenceSection>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "proofs", title: "Proofs and integrity", states: PROOFS_STATES },
];
