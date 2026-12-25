/**
 * NOT ON A PAGE YET. The two views of an autonomy policy, each made of the kit's parts from one
 * answer of the shape the server will give (`autonomy-read.ts`). The workbench draws them from
 * made-up answers; they become the page of a policy once `GET /api/factory/<id>/autonomy` exists.
 */
import {
  PolicyAssessments,
  PolicyBody,
  PolicyCard,
  PolicyHead,
  PolicyMeters,
  PolicyReadiness,
  PolicyReplay,
  PolicyStats,
} from "../../kit/policy.tsx";
import {
  PolicyChange,
  PolicyMarked,
  PolicyOffLink,
  PolicyPaths,
  PolicyRow,
  PolicyRows,
  PolicyRubric,
  PolicySource,
  PolicyUnder,
} from "../../kit/policy-settings.tsx";
import { Settings } from "../../kit/settings.tsx";
import { agoText } from "../../kit/format.ts";
import {
  isReady,
  metersOf,
  type PolicyData,
  replayOf,
  rowsOf,
  sourceText,
  statsOf,
} from "./autonomy-read.ts";
import { StageName } from "../../kit/stage-name.tsx";

interface Shown {
  readonly policy: PolicyData;
  readonly now: string;
}

const Head = ({ policy, view }: Shown & { view: "policy" | "record" }) => (
  <PolicyHead
    gate={policy.gate}
    mode={policy.mode}
    view={view}
    labelled={policy.record.labelled}
    needed={policy.record.needed}
  />
);

/** The record of a policy: what it said, what people then answered, and how far it is from enforcing. */
export const PolicyRecordView = ({ policy, now }: Shown) => (
  <>
    <Head policy={policy} now={now} view="record" />
    <PolicyBody>
      <PolicyStats stats={statsOf(policy, now)} />
      <PolicyReadiness
        needed={policy.record.needed}
        missLimit={policy.record.missLimitPercent}
        ready={isReady(policy)}
        meters={metersOf(policy)}
      />
      <PolicyAssessments
        lead={`Every ${policy.gate} gate the policy assessed. A row from before the last policy edit stays visible but no longer counts.`}
        total={policy.total}
        rows={rowsOf(policy, now)}
      />
      <PolicyReplay replay={replayOf(policy, now)} />
    </PolicyBody>
  </>
);

const NAV = [
  "Mode",
  "Applies to",
  "Required facts",
  "Always ask a person",
  "Judge",
  "When no person is asked",
  "Changing the policy",
];

function ModeCard({ policy }: Shown) {
  const { record } = policy;
  const ready = isReady(policy);
  const enforcing = policy.mode === "enforce";
  return (
    <PolicyCard
      look="set"
      title="Mode"
      lead="Whether the policy only records, or may keep the gate closed."
    >
      <PolicyRows>
        <PolicyRow label="Mode" source={sourceText(policy.modeSource)}>
          <PolicyMarked icon={enforcing ? "security" : "eye"} tone="policy">
            <b>{enforcing ? "Enforce" : "Shadow"}</b>
            <span className="ofs-policy-quiet">
              {enforcing
                ? ": keeps the gate closed when all three steps agree."
                : ": records what it would decide; you're still asked."}
            </span>
          </PolicyMarked>
        </PolicyRow>
        <PolicyRow label="Enforce" source="set by the record">
          <PolicyMarked icon={ready ? "check" : "lock"}>
            <b className="ofs-policy-locked">{ready ? "Unlocked" : "Locked"}</b>
            <span className="ofs-policy-quiet">
              {" "}
              · unlocks at {record.needed} labelled answers under this policy
              and ≤ {record.missLimitPercent}% misses. Now {record.labelled} /{" "}
              {record.needed} · {record.misses}{" "}
              {record.misses === 1 ? "miss" : "misses"}.
            </span>
          </PolicyMarked>
          <PolicyMeters size="small" meters={metersOf(policy, "small")} />
          <PolicyOffLink text="See the record" />
          <PolicyUnder>
            Changing <code>mode: enforce</code> is one line in factory.yaml. It
            takes effect only while the record is valid.
          </PolicyUnder>
        </PolicyRow>
      </PolicyRows>
    </PolicyCard>
  );
}

/** The policy as it is written in the factory's file. */
export const PolicySettingsView = ({
  policy,
  now,
  navTitle = "On this page",
}: Shown & {
  /** The name of the list of its parts, where a page holds more than one such list. */
  readonly navTitle?: string;
}) => (
  <>
    <Head policy={policy} now={now} view="policy" />
    <Settings
      under="tabs"
      navTitle={navTitle}
      nav={NAV.map((label, at) => ({
        label,
        to: `#policy-${at}`,
        current: at === 0,
      }))}
    >
      <PolicyBody look="settings">
        <ModeCard policy={policy} now={now} />
        <PolicyCard
          look="set"
          title="Applies to"
          lead="Which gate the policy may skip."
        >
          <PolicyRows>
            <PolicyRow label="Gate" source={sourceText(policy.gateSource)}>
              <code>{policy.gate}</code>
              <span className="ofs-policy-quiet"> · after </span>
              <StageName id={policy.stage} />
            </PolicyRow>
            <PolicyRow label="Answers">
              {policy.answers.map((answer, at) => (
                <span key={answer}>
                  {at > 0 && <span className="ofs-policy-under-word"> / </span>}
                  <code>{answer}</code>
                </span>
              ))}
              <PolicyUnder>
                When the policy decides, the gate is answered{" "}
                {policy.answers[0]}. It never gives another answer.
              </PolicyUnder>
            </PolicyRow>
            <PolicyRow label="Never skipped">
              <PolicyMarked icon="hand">
                A gate a worker asked for always opens. Plan gates aren't
                covered.
              </PolicyMarked>
            </PolicyRow>
          </PolicyRows>
        </PolicyCard>
        <PolicyCard
          look="set"
          over="Step 1"
          title="Required facts"
          lead="All must hold. Read from the task's log, so this step reads no text and costs nothing."
          end={<PolicySource text="x-ofs.autonomy.require" />}
        >
          <PolicyRows>
            {policy.require.map(({ name, about }) => (
              <PolicyRow key={name} mono label={name}>
                <span className="ofs-policy-quiet">{about}</span>
              </PolicyRow>
            ))}
          </PolicyRows>
        </PolicyCard>
        <PolicyCard
          look="set"
          over="Step 2"
          title="Always ask a person"
          lead="Any match sends the change to you. The judge can't overrule this list."
          end={<PolicySource text="x-ofs.autonomy.never" />}
        >
          <PolicyRows>
            <PolicyRow label="Paths">
              {policy.never.paths.length === 0 ? (
                "None"
              ) : (
                <PolicyPaths paths={policy.never.paths} />
              )}
              <PolicyUnder>A changed file under any of these.</PolicyUnder>
            </PolicyRow>
            <PolicyRow label="Dependency changes">
              {policy.never.dependencyChange ? "Yes" : "No"}
              <PolicyUnder>Any change to a manifest or lockfile.</PolicyUnder>
            </PolicyRow>
            <PolicyRow label="Diff size">
              {policy.never.minDiffLines === null
                ? "Any size"
                : `Larger than ${policy.never.minDiffLines} lines`}
            </PolicyRow>
          </PolicyRows>
        </PolicyCard>
        <PolicyCard
          look="set"
          over="Step 3"
          title="Judge"
          lead="Asked only when steps 1 and 2 pass. Any vote for a person means a person."
        >
          <PolicyRows>
            <PolicyRow label="Scorer" source={sourceText(policy.judge.source)}>
              <PolicyOffLink look="mono" text={policy.judge.scorer} />
              <PolicyUnder>
                File <code>{policy.judge.file}</code>
              </PolicyUnder>
            </PolicyRow>
            <PolicyRow label="Votes">
              {policy.judge.votes}, each in a fresh conversation. All must say{" "}
              <code>no-person</code>.
            </PolicyRow>
            <PolicyRow label="Model">
              <code>{policy.judge.model}</code>
              <PolicyUnder>Set in the scorer file.</PolicyUnder>
            </PolicyRow>
            <PolicyRow label="Rubric">
              <PolicyRubric text={policy.judge.rubric} />
              <PolicyOffLink text="View full rubric" />
            </PolicyRow>
          </PolicyRows>
        </PolicyCard>
        <PolicyCard
          look="set"
          title="When no person is asked"
          lead="What the task does once the policy keeps the gate closed in enforce."
        >
          <PolicyRows>
            <PolicyRow label="Pull request">
              The description says no person was asked, with the policy digest.
            </PolicyRow>
            <PolicyRow label="Auto-merge" source="x-ofs.autonomy.autoMerge">
              <b>{policy.autoMerge ? "On" : "Off"}</b>
              <PolicyUnder>
                When on, it sets the forge's auto-merge (
                <code>gh pr merge --auto</code>), so the PR merges once required
                checks pass. The runtime never merges.
              </PolicyUnder>
            </PolicyRow>
          </PolicyRows>
        </PolicyCard>
        <PolicyChange
          digest={policy.digest}
          changed={`${agoText(policy.changedAt, now)} ago`}
        />
      </PolicyBody>
    </Settings>
  </>
);
