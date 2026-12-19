import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  Diagnostics,
  FromExtends,
  Readiness,
  Workers,
} from "./factory-facts.tsx";
import { Permissions } from "./permissions.tsx";
import { ReviewerPlan } from "./reviewers.tsx";
import { StageFacts } from "./stage-parts.tsx";
import { mapResponse } from "./test-data.ts";

test("a machine that cannot run the factory says what is missing, each with its command", () => {
  const data = mapResponse({
    readiness: {
      canRun: false,
      unmappedRoles: [{ role: "reviewer", workers: ["verifier", "checker"] }],
      missingAdapters: [{ adapter: "gemini", workers: ["planner"] }],
      missingCheckouts: [
        {
          repository: "example-org/platform",
          reason: "gone",
          command: "ofs checkout example-org/platform <directory>",
        },
        {
          repository: "example-org/docs",
          reason: "unmapped",
          command: "ofs checkout example-org/docs <directory>",
        },
      ],
      renamed: { registeredAs: "storefront", nowNamed: "shop" },
      other: ["a setting the executor cannot read"],
    },
  });
  const { container } = render(<Readiness data={data} />);
  const panel = screen.getByRole("region", {
    name: "This machine cannot run this factory yet",
  });
  expect(panel.getAttribute("data-tone")).toBe("attention");
  const text = container.textContent ?? "";
  expect(text).toContain(
    "factory.yaml now names it shop, but it is registered as storefront",
  );
  expect(text).toContain(
    "Role reviewer is not mapped — declared by verifier, checker.",
  );
  expect(text).toContain("No adapter gemini — used by planner.");
  expect(text).toContain(
    "The checkout of example-org/platform is gone — the folder the machine config maps it to is not there any more.",
  );
  expect(text).toContain("No checkout for example-org/docs");
  expect(text).toContain("a setting the executor cannot read");
  expect(screen.getByText("ofs register <path-to-factory>")).toBeTruthy();
  expect(
    screen.getByText("ofs checkout example-org/docs <directory>"),
  ).toBeTruthy();
  // Not by colour alone: an icon and the words.
  expect(panel.querySelector('[data-icon="error"]')).not.toBeNull();
});

test("workers: role, mapping, shared base, what each runs, and a review worker's candidates", () => {
  const data = mapResponse();
  render(
    <Workers
      workers={[
        ...data.workers,
        {
          id: "verifier",
          local: true,
          role: "custom",
          declaredRole: "reviewer",
          roleMapped: true,
          adapter: "codex",
          model: "first",
          runs: ["verify"],
          reviewers: {
            candidates: [
              { adapter: "codex", model: "first", family: "openai" },
            ],
            unmapped: true,
          },
        },
      ]}
    />,
  );
  expect(screen.getByText("role planner · not mapped here")).toBeTruthy();
  expect(screen.getByText("role reviewer")).toBeTruthy();
  expect(screen.getByText("shared")).toBeTruthy();
  expect(screen.getByText("claude-code · fixture-model · low")).toBeTruthy();
  expect(screen.getByText("warp/core/plan@1.0.0")).toBeTruthy();
  expect(screen.getByText("runs nothing in this blueprint")).toBeTruthy();
  expect(screen.getByText("runs the blueprint, report")).toBeTruthy();
  expect(screen.getByText(/its own model is the only candidate/)).toBeTruthy();
  expect(screen.queryByText("codex · first", { selector: "p" })).toBeNull();
});

test("who reviews at high risk, and when no escalation model is named", () => {
  const candidate = { adapter: "codex", model: "a", family: "openai" };
  const { container, rerender } = render(
    <ReviewerPlan
      plan={{
        candidates: [candidate],
        escalation: [{ ...candidate, model: "big" }],
      }}
    />,
  );
  expect(container.textContent).toContain(
    "Candidates on this machine, in that order (1 candidate):",
  );
  expect(
    screen.getByText("At high risk the escalation models review instead:"),
  ).toBeTruthy();
  expect(screen.getByText("codex · big")).toBeTruthy();
  rerender(<ReviewerPlan plan={{ candidates: [], escalationMissing: true }} />);
  expect(
    screen.getByText(/no candidate names one on this machine/),
  ).toBeTruthy();
});

test("what extends resolved to, and the stages an import supplied", () => {
  const data = mapResponse({
    components: [
      {
        kind: "worker",
        ref: "warp/core/triage@^1",
        version: "1.0.0",
        source: "path:../../components",
      },
    ],
  });
  const stages = data.blueprint?.stages ?? [];
  const first = stages[0];
  if (first !== undefined)
    stages[0] = { ...first, importedFrom: "warp/core/flow@2.0.0" };
  const { container } = render(<FromExtends data={data} />);
  const text = container.textContent ?? "";
  expect(text).toContain(
    "warp/core/triage@^1resolved to1.0.0frompath:../../components",
  );
  expect(text).toContain("plancame fromwarp/core/flow@2.0.0");
  render(<FromExtends data={mapResponse()} />);
  expect(
    screen.getByText(/Nothing in this factory comes from a shared component/),
  ).toBeTruthy();
});

test("validation: nothing when there is no diagnostic, else each with its severity in words", () => {
  const { container, rerender } = render(<Diagnostics diagnostics={[]} />);
  expect(container.textContent).toBe("");
  rerender(
    <Diagnostics
      diagnostics={[
        { code: "roles/partial", severity: "warning", message: "some roles" },
      ]}
    />,
  );
  const panel = screen.getByRole("region", { name: /Validation/ });
  expect(within(panel).getByText("warning")).toBeTruthy();
  expect(within(panel).queryByText(/error/)).toBeNull();
});

test("permissions: the layers that replaced rules, a rule with no condition, and no rule at all", () => {
  const { permissions } = mapResponse();
  const { container, rerender } = render(
    <Permissions
      permissions={{
        ...permissions,
        machineReplaced: true,
        factoryReplaced: true,
      }}
    />,
  );
  const text = container.textContent ?? "";
  expect(text).toContain(
    "this machine replaced the runtime’s rules; the factory replaced the rules before it",
  );
  expect(text).toContain(", then 3 rules (2 allow, 1 deny).");
  expect(text).toContain("The 3 rules, in order");
  const rules = container.querySelectorAll("[data-slot=map-rule]");
  expect(rules[0]?.textContent).toContain("kinds readpaths inside");
  expect(rules[1]?.textContent).toContain("command matches \\bsudo\\b");
  expect(rules[1]?.textContent).toContain("tool matches x");
  expect(rules[1]?.textContent).toContain("path matches ^/etc");
  expect(rules[1]?.textContent).toContain("the factory");
  expect(rules[2]?.textContent).toContain("any request");
  expect(rules[2]?.textContent).toContain("this machine");
  rerender(
    <Permissions
      permissions={{ ...permissions, default: "allow", rules: [] }}
    />,
  );
  expect(
    screen.getByText("No rule: the default answers every request."),
  ).toBeTruthy();
  expect(screen.getByText("allow by default")).toBeTruthy();
});

test("a stage's facts: where it came from, its review, its proof plan and its evidence", () => {
  const stage = mapResponse().blueprint?.stages[1];
  if (stage === undefined) throw new Error("no stage");
  const { container } = render(
    <StageFacts
      stage={{
        ...stage,
        importedFrom: "warp/core/build@1.0.0",
        review: { author: "implementer", maxDiffBytes: 4000 },
        proofPlan: { gate: "plan-ok", approve: ["approve", "yes"] },
        collectsEvidence: true,
        reasoningLevel: "high",
      }}
    />,
  );
  const text = container.textContent ?? "";
  expect(text).toContain("warp/core/build@1.0.0");
  expect(text).toContain(
    "a review stage; at most 4000 bytes of diff, of implementer's change",
  );
  expect(text).toContain(
    "a person approves it at gate plan-ok by answering approve or yes",
  );
  expect(text).toContain("collected in clean checkouts after the checks pass");
  expect(text).toContain("claude-code · test-model · high");
  render(<StageFacts stage={{ ...stage, review: { maxDiffBytes: 10 } }} />);
  expect(
    screen.getByText("a review stage; at most 10 bytes of diff"),
  ).toBeTruthy();
});
