/**
 * The two responses the map reads, parsed where they enter the page: the map of one factory
 * (`/api/factory/<id>`, or `/api/factory` for the first one) and where its tasks are
 * (`/api/factory/<id>/live`, with `?stage=` for that stage's recent visits), and its poll triggers
 * (`/api/factory/<id>/triggers`). Each schema is
 * declared as producing the server's own type, so the compiler says when the two drift apart.
 */
import { z } from "zod";
import type {
  DiagnosticView,
  FactoryLiveResponse,
  FactoryMapResponse,
  FactoryTriggersResponse,
  MapBlueprintView,
  MapCheckView,
  MapComponentView,
  MapEdgeView,
  MapGateView,
  MapPermissionRuleView,
  MapPermissionsView,
  MapReadinessView,
  MapReviewerCandidateView,
  MapReviewerPlanView,
  MapScopeView,
  MapStageView,
  MapTaskPositionView,
  MapVisitView,
  MapWorkerView,
  PollView,
  TriggerView,
} from "../../../../src/ui/server/api-types.ts";
import { factoryRefSchema, taskStatusSchema } from "../../data/schemas.ts";

const strings = z.array(z.string());

const status = taskStatusSchema;

const edge: z.ZodType<MapEdgeView> = z.object({
  to: z.string(),
  when: z.string().exactOptional(),
});

const gate: z.ZodType<MapGateView> = z.object({
  name: z.string(),
  opens: z.enum(["always", "when", "openIf", "requested"]),
  when: z.string().exactOptional(),
  openIf: z.string().exactOptional(),
  prompt: z.string(),
  outputs: z.string(),
  answers: strings.exactOptional(),
});

const check: z.ZodType<MapCheckView> = z.object({
  name: z.string(),
  run: z.string(),
  timeoutSeconds: z.number(),
});

const candidate: z.ZodType<MapReviewerCandidateView> = z.object({
  adapter: z.string(),
  model: z.string(),
  reasoningLevel: z.string().exactOptional(),
  family: z.string(),
});

const reviewers: z.ZodType<MapReviewerPlanView> = z.object({
  role: z.string().exactOptional(),
  candidates: z.array(candidate),
  escalation: z.array(candidate).exactOptional(),
  escalationMissing: z.boolean().exactOptional(),
  unmapped: z.boolean().exactOptional(),
});

const stage: z.ZodType<MapStageView> = z.object({
  name: z.string(),
  displayName: z.string().exactOptional(),
  description: z.string().exactOptional(),
  scope: z.string(),
  kind: z.enum(["leaf", "scope"]),
  worker: z.string(),
  adapter: z.string(),
  model: z.string(),
  reasoningLevel: z.string().exactOptional(),
  session: z.enum(["inline", "child"]),
  conversation: z.enum(["worker", "fresh"]),
  maxVisits: z.number(),
  maxAttempts: z.number(),
  gates: z.array(gate),
  checks: z.array(check),
  to: z.array(edge),
  prompt: z.string(),
  inputs: z.string().exactOptional(),
  outputs: z.string().exactOptional(),
  outputSchema: z.json().exactOptional(),
  review: z
    .object({ author: z.string().exactOptional(), maxDiffBytes: z.number() })
    .exactOptional(),
  reviewers: reviewers.exactOptional(),
  proofPlan: z.object({ gate: z.string(), approve: strings }).exactOptional(),
  collectsEvidence: z.boolean().exactOptional(),
  importedFrom: z.string().exactOptional(),
});

const scope: z.ZodType<MapScopeView> = z.object({
  name: z.string(),
  worker: z.string(),
  start: z.array(edge),
  stages: strings,
  depth: z.number(),
});

const blueprint: z.ZodType<MapBlueprintView> = z.object({
  scopes: z.array(scope),
  stages: z.array(stage),
});

const worker: z.ZodType<MapWorkerView> = z.object({
  id: z.string(),
  local: z.boolean(),
  role: z.string(),
  description: z.string().exactOptional(),
  declaredRole: z.string().exactOptional(),
  roleMapped: z.boolean().exactOptional(),
  adapter: z.string(),
  model: z.string(),
  reasoningLevel: z.string().exactOptional(),
  sharedBase: z.string().exactOptional(),
  runs: strings,
  reviewers: reviewers.exactOptional(),
});

const rule: z.ZodType<MapPermissionRuleView> = z.object({
  action: z.enum(["allow", "deny"]),
  from: z.enum(["runtime", "machine", "factory"]),
  kinds: strings.exactOptional(),
  location: z.enum(["inside", "outside"]).exactOptional(),
  commands: strings.exactOptional(),
  tools: strings.exactOptional(),
  paths: strings.exactOptional(),
  under: strings.exactOptional(),
  reason: z.string().exactOptional(),
});

const permissions: z.ZodType<MapPermissionsView> = z.object({
  default: z.enum(["allow", "deny"]),
  rules: z.array(rule),
  machineReplaced: z.boolean(),
  factoryReplaced: z.boolean(),
});

const component: z.ZodType<MapComponentView> = z.object({
  kind: z.enum(["blueprint", "worker"]),
  ref: z.string(),
  version: z.string(),
  source: z.string(),
});

const diagnostic: z.ZodType<DiagnosticView> = z.object({
  code: z.string(),
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  file: z.string().exactOptional(),
  pointer: z.string().exactOptional(),
});

const readiness: z.ZodType<MapReadinessView> = z.object({
  canRun: z.boolean(),
  unmappedRoles: z.array(z.object({ role: z.string(), workers: strings })),
  missingAdapters: z.array(z.object({ adapter: z.string(), workers: strings })),
  missingCheckouts: z.array(
    z.object({
      repository: z.string(),
      reason: z.enum(["unmapped", "gone"]),
      command: z.string(),
    }),
  ),
  renamed: z
    .object({ registeredAs: z.string(), nowNamed: z.string() })
    .exactOptional(),
  other: strings,
});

export const factoryMapSchema: z.ZodType<FactoryMapResponse> = z.object({
  now: z.string(),
  factory: z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().exactOptional(),
    repositories: strings,
  }),
  factories: z.array(factoryRefSchema),
  blueprint: blueprint.exactOptional(),
  workers: z.array(worker),
  components: z.array(component),
  permissions,
  diagnostics: z.array(diagnostic),
  readiness,
});

const position: z.ZodType<MapTaskPositionView> = z.object({
  id: z.string(),
  title: z.string(),
  status,
  stage: z.string(),
  since: z.string().exactOptional(),
});

const visit: z.ZodType<MapVisitView> = z.object({
  taskId: z.string(),
  title: z.string(),
  status,
  visit: z.number(),
  at: z.string(),
});

const pollView: z.ZodType<PollView> = z.object({
  automation: z.string(),
  at: z.string(),
  result: z.enum(["ok", "failed"]),
  reason: z.string().exactOptional(),
  exitCode: z.number().nullable(),
  items: z.number(),
  new: z.number(),
  started: z.array(z.object({ key: z.string(), taskId: z.string() })),
  held: strings,
  refused: z.array(z.object({ key: z.string(), reason: z.string() })),
  output: z.string().exactOptional(),
});

const triggerView: z.ZodType<TriggerView> = z.object({
  automation: z.string(),
  schedule: strings,
  run: z.string(),
  maxItems: z.number(),
  timeoutSeconds: z.number(),
  stage: z.string().exactOptional(),
  lastPoll: pollView.exactOptional(),
  nextDue: z.string().exactOptional(),
  failedInRow: z.number(),
  failedInRowAtLeast: z.boolean(),
});

export const factoryTriggersSchema: z.ZodType<FactoryTriggersResponse> =
  z.object({
    now: z.string(),
    polling: z.boolean(),
    factory: z.object({ id: z.string(), name: z.string() }),
    triggers: z.array(triggerView),
    problem: z.string().exactOptional(),
  });

export const factoryLiveSchema: z.ZodType<FactoryLiveResponse> = z.object({
  now: z.string(),
  stages: z.record(
    z.string(),
    z.object({ here: z.number(), entries: z.number() }),
  ),
  positions: z.array(position),
  visits: z.array(visit),
});
