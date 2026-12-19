/**
 * Responses for the map's tests: a factory whose blueprint is the layout tests' small one with a
 * gate, a check, a review stage and text holding markup, its live layer, and the fake server that
 * answers both.
 */
import type {
  FactoryLiveResponse,
  FactoryMapResponse,
  MapBlueprintView,
} from "../../../../src/ui/web/api-types.ts";
import { type FakeAnswer, json } from "../../testing/fakes.ts";
import { small } from "./layout/test-blueprints.ts";

export const NOW = "2026-03-08T12:00:00.000Z";

function blueprint(): MapBlueprintView {
  const b = small();
  b.stages = b.stages.map((s) => {
    if (s.name === "build")
      return {
        ...s,
        session: "child",
        prompt: "Build it. <script>alert(1)</script>",
        checks: [{ name: "tests", run: "npm test", timeoutSeconds: 600 }],
        gates: [
          {
            name: "ship",
            opens: "always",
            prompt: "Ship this <b>change</b>?",
            outputs: "",
            answers: ["approve", "reject"],
          },
          {
            name: "name",
            opens: "openIf",
            openIf: "test -f need-name",
            prompt: "Which name?",
            outputs: "a short name",
          },
          {
            name: "why",
            opens: "when",
            when: "The worker is unsure.",
            prompt: "Why?",
            outputs: "a reason",
          },
        ],
      };
    if (s.name === "check")
      return {
        ...s,
        displayName: "Check the work",
        conversation: "fresh",
        reviewers: {
          role: "reviewer",
          candidates: [
            { adapter: "codex", model: "gpt-x", family: "openai" },
            {
              adapter: "claude-code",
              model: "opus",
              reasoningLevel: "high",
              family: "anthropic",
            },
          ],
        },
      };
    return s;
  });
  return b;
}

export function mapResponse(
  over: Partial<FactoryMapResponse> = {},
): FactoryMapResponse {
  return {
    now: NOW,
    factory: {
      id: "f-1",
      name: "storefront",
      description: "Changes to the <i>shop</i>.",
      repositories: ["example-org/storefront"],
    },
    factories: [
      { id: "f-1", name: "storefront" },
      { id: "f-2", name: "docs" },
    ],
    blueprint: blueprint(),
    workers: [
      {
        id: "foreman",
        local: true,
        role: "foreman",
        adapter: "claude-code",
        model: "fixture-model",
        runs: ["the blueprint", "report"],
      },
      {
        id: "planner",
        local: false,
        role: "custom",
        declaredRole: "planner",
        roleMapped: false,
        adapter: "claude-code",
        model: "fixture-model",
        reasoningLevel: "low",
        description: "Plans changes.",
        sharedBase: "warp/core/plan@1.0.0",
        runs: [],
      },
    ],
    components: [],
    permissions: {
      default: "deny",
      rules: [
        {
          action: "allow",
          from: "runtime",
          kinds: ["read"],
          location: "inside",
          reason: "read inside the workspace",
        },
        {
          action: "deny",
          from: "factory",
          commands: ["\\bsudo\\b"],
          tools: ["x"],
          paths: ["^/etc"],
        },
        { action: "allow", from: "machine", kinds: [] },
      ],
      machineReplaced: false,
      factoryReplaced: false,
    },
    diagnostics: [],
    readiness: {
      canRun: true,
      unmappedRoles: [],
      missingAdapters: [],
      missingCheckouts: [],
      other: [],
    },
    ...over,
  };
}

export function liveResponse(
  over: Partial<FactoryLiveResponse> = {},
): FactoryLiveResponse {
  return {
    now: NOW,
    stages: {
      build: { here: 2, entries: 5 },
      plan: { here: 0, entries: 3 },
    },
    positions: [
      {
        id: "t-1",
        title: "Add a <b>gift</b> message",
        status: "running",
        stage: "build",
        since: "2026-03-08T11:00:00.000Z",
      },
      {
        id: "t-2",
        title: "Fix rounding",
        status: "waiting_gate",
        stage: "build",
      },
    ],
    visits: [],
    ...over,
  };
}

/** The fake server's table for factory `f-1`: its map, its live layer, the visits of `build`. */
export function answers(
  map: FactoryMapResponse = mapResponse(),
): Map<string, FakeAnswer> {
  return new Map([
    ["/api/factory", json(map)],
    ["/api/factory/f-1", json(map)],
    ["/api/factory/f-1/live", json(liveResponse())],
    [
      "/api/factory/f-1/live?stage=build",
      json(
        liveResponse({
          visits: [
            {
              taskId: "t-9",
              title: "An older change",
              status: "completed",
              visit: 2,
              at: "2026-03-07T12:00:00.000Z",
            },
          ],
        }),
      ),
    ],
  ]);
}
