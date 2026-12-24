import type { AutonomyPolicyResponse } from "../../../src/ui/server/api/autonomy-types.ts";
import { readPolicy } from "../pages/settings/autonomy-read.ts";
import {
  PolicyRecordView,
  PolicySettingsView,
} from "../pages/settings/autonomy-view.tsx";
import {
  NOW,
  POLICY,
  POLICY_ENFORCING,
  POLICY_MISSED,
} from "../pages/settings/seed-autonomy.ts";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";

/** A made-up answer, read as a page will read the server's. */
function read(view: AutonomyPolicyResponse) {
  const policy = readPolicy(view);
  if (policy === undefined)
    throw new Error("a made-up policy that is not read");
  return policy;
}

const record =
  (view: AutonomyPolicyResponse): BenchState["draw"] =>
  () => <PolicyRecordView policy={read(view)} now={NOW} />;
const settings =
  (view: AutonomyPolicyResponse): BenchState["draw"] =>
  (surface) => (
    <PolicySettingsView
      policy={read(view)}
      now={NOW}
      navTitle={`On this page: ${view.mode}, on ${surface}`}
    />
  );

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "policy-record",
    title: "Policy record",
    states: [
      { name: "Shadow: 14 of 20 answers", draw: record(POLICY) },
      { name: "Enforce: the record is valid", draw: record(POLICY_ENFORCING) },
      { name: "Over the limit, never replayed", draw: record(POLICY_MISSED) },
    ],
  },
  {
    id: "policy-settings",
    title: "Policy settings",
    states: [
      { name: "Shadow: enforce locked", draw: settings(POLICY) },
      { name: "Enforce, with auto-merge", draw: settings(POLICY_ENFORCING) },
    ],
  },
];
