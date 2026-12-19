/**
 * The factory map (`#/factory/<id>`, `#/factory/<id>?stage=<name>`): the blueprint of one
 * registered factory as a graph, drawn from the files the runtime itself loads and resolves.
 *
 * The drawing is SVG built element by element (`svg.ts`), laid out by `map-layout.ts` — the page's
 * own code, the same on every reload for the same factory. Every stage box is a button: Tab
 * reaches it and Enter or Space opens the stage's definition beside the graph. Under the graph is
 * the same blueprint as an ordered list, so the drawing is never the only way to read it.
 *
 * A live layer over the drawing says how many tasks sit at each stage and which; it is refreshed
 * from the event stream. A factory that does not load or does not validate shows its diagnostics
 * where the graph would be, never a blank page.
 */
import { enc, getJson } from "../api.js";
import type {
  DiagnosticView,
  FactoryLiveResponse,
  FactoryMapResponse,
  MapGateView,
  MapPermissionRuleView,
  MapReviewerCandidateView,
  MapReviewerPlanView,
  MapStageView,
  MapVisitView,
} from "../../server/api-types.js";
import { h, keepFocus, replace, type Child } from "../dom.js";
import { age, plural, stamp } from "../format.js";
import { icon } from "../icons.js";
import {
  clip,
  layoutBlueprint,
  METRICS,
  readingOrder,
  type GraphLayout,
  type LayoutNode,
} from "../map-layout.js";
import { path, svg, svgText } from "../svg.js";
import { route, type View, type ViewContext } from "../view.js";
import { command, empty, errorBox, kv, statusBadge } from "../widgets.js";

/** The zoom steps of the graph, and which of them is 100%. */
const ZOOMS = [0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.5];
const ZOOM_ONE = 4;

/** How a gate opens, in words. */
function gateOpening(gate: MapGateView): string {
  if (gate.opens === "when")
    return "opens when the scope worker decides the condition holds";
  if (gate.opens === "openIf") return "opens when a command exits 0";
  return "always opens";
}

function stageTitle(stage: MapStageView): string {
  return stage.displayName !== undefined && stage.displayName !== stage.name
    ? `${stage.name} (${stage.displayName})`
    : stage.name;
}

/**
 * What a screen reader hears when it reaches a stage box. It begins with the text drawn in the box,
 * so the name matches what a person sees, and goes on with the whole of what the box had to clip
 * and with every transition out of the stage.
 */
function stageLabel(
  drawn: readonly string[],
  stage: MapStageView | undefined,
  fallback: string,
): string {
  const start = drawn.join(" ");
  if (!stage) return `${start}. ${fallback}`;
  const bits = [
    `stage ${stageTitle(stage)}`,
    stage.kind === "scope" ? "a scope" : "",
    stage.reviewers !== undefined
      ? `worker ${stage.worker}; the review policy chooses the reviewer for each task`
      : `worker ${stage.worker} on ${stage.adapter} ${stage.model}`,
    stage.session === "child"
      ? "run of its own"
      : "in the run of the worker that drives the scope",
    `at most ${plural(stage.maxVisits, "visit")}`,
    stage.to
      .map((e) =>
        e.when !== undefined
          ? `goes to ${e.to} when ${e.when}`
          : `goes to ${e.to}`,
      )
      .join("; "),
  ];
  return `${start}. ${bits.filter(Boolean).join(", ")}. Opens its definition.`;
}

// ---------------------------------------------------------------------------
// The drawing
// ---------------------------------------------------------------------------

interface Graph {
  root: SVGSVGElement;
  layout: GraphLayout;
  /** Stage name -> its box, so the live layer and the selection can find it. */
  boxes: Map<string, SVGGElement>;
  /** Stage name -> the badge that carries its live count, drawn in a layer of its own. */
  counts: Map<string, SVGGElement>;
  /** Stage name -> the box's label without the live count. */
  labels: Map<string, string>;
}

function arrowMarkers(): SVGDefsElement {
  const head = (id: string, cls: string) =>
    svg(
      "marker",
      {
        id,
        markerWidth: 9,
        markerHeight: 9,
        refX: 8,
        refY: 4.5,
        orient: "auto",
        markerUnits: "userSpaceOnUse",
      },
      svg("path", { d: "M 0 0.8 L 8.4 4.5 L 0 8.2 z", class: cls }),
    );
  return svg(
    "defs",
    {},
    head("map-arrow", "map-arrow-head"),
    head("map-arrow-back", "map-arrow-head is-back"),
  ) as SVGDefsElement;
}

function drawEdges(layout: GraphLayout): SVGGElement {
  const group = svg("g", { class: "map-edges", "aria-hidden": "true" });
  for (const edge of layout.edges) {
    group.appendChild(
      svg("path", {
        class: `map-edge${edge.back ? " is-back" : ""}`,
        d: path(edge.points),
        "marker-end": `url(#${edge.back ? "map-arrow-back" : "map-arrow"})`,
      }),
    );
  }
  for (const edge of layout.edges) {
    if (!edge.label) continue;
    const { x, y, w, h, text } = edge.label;
    group.appendChild(
      svg(
        "g",
        { class: `map-when${edge.back ? " is-back" : ""}` },
        svg("rect", {
          x,
          y,
          width: w,
          height: h,
          rx: 4,
          class: "map-when-box",
        }),
        svgText(x + w / 2, y + h / 2 + 4, text, "map-when-text", "middle"),
      ),
    );
  }
  return group as SVGGElement;
}

/**
 * The text drawn in a box: the stage's name and, under it, what it runs on, each clipped to the
 * width of the box (the layout sized the box from the same strings, so little is ever cut).
 */
function nodeLines(node: LayoutNode): string[] {
  const fits = (charWidth: number) =>
    Math.max(8, Math.floor((node.w - 26) / charWidth));
  const name = clip(node.label, fits(METRICS.charW));
  // A scope's box holds its whole scope, so only its header carries text: the name and one line.
  return node.kind === "scope"
    ? [name, clip(node.lines.join(" · "), fits(METRICS.lineCharW))]
    : [name, ...node.lines.map((line) => clip(line, fits(METRICS.lineCharW)))];
}

function drawText(node: LayoutNode, lines: readonly string[]): SVGGElement {
  const scope = node.kind === "scope";
  const left = node.x + 13;
  const lineY = (i: number) =>
    scope ? (i === 0 ? 16 : 30) : i === 0 ? 21 : 24 + i * 12;
  const group = svg("g", {});
  lines.forEach((line, i) =>
    group.appendChild(
      svgText(left, node.y + lineY(i), line, i === 0 ? "map-name" : "map-line"),
    ),
  );
  return group as SVGGElement;
}

/**
 * One box. The clickable, focusable part holds only the shapes: the text is drawn in a layer above
 * it that takes no pointer events and is hidden from screen readers, so the button's whole name is
 * its `aria-label` — which starts with the stage's name and then says everything the drawn lines
 * had to clip.
 */
function drawNode(
  node: LayoutNode,
  stage: MapStageView | undefined,
  onOpen: (name: string) => void,
  graph: Graph,
): SVGGElement {
  const scope = node.kind === "scope";
  const label = stageLabel(nodeLines(node), stage, "Opens its definition.");
  const group = svg("g", {
    class: `map-node is-${node.kind}`,
    tabindex: 0,
    role: "button",
    "data-stage": node.id,
    "data-key": `stage:${node.id}`,
    "aria-label": label,
  }) as SVGGElement;
  group.appendChild(
    svg("rect", {
      x: node.x,
      y: node.y,
      width: node.w,
      height: node.h,
      rx: 8,
      class: "map-box",
    }),
  );
  if (scope)
    group.appendChild(
      svg("rect", {
        x: node.x,
        y: node.y,
        width: node.w,
        height: METRICS.scopeHeadH,
        rx: 8,
        class: "map-box-head",
      }),
    );
  graph.boxes.set(node.id, group);
  graph.labels.set(node.id, label);
  group.addEventListener("click", () => onOpen(node.id));
  group.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onOpen(node.id);
  });
  return group;
}

function drawTerminal(node: LayoutNode): SVGGElement {
  return svg(
    "g",
    { class: `map-term is-${node.kind}`, "aria-hidden": "true" },
    svg("rect", {
      x: node.x,
      y: node.y,
      width: node.w,
      height: node.h,
      rx: node.h / 2,
      class: "map-term-box",
    }),
    svgText(
      node.x + node.w / 2,
      node.y + node.h / 2 + 4,
      node.label,
      "map-term-text",
      "middle",
    ),
  ) as SVGGElement;
}

function drawBadge(node: LayoutNode): SVGGElement {
  return svg(
    "g",
    { class: "map-count", "data-stage": node.id },
    svg("circle", {
      cx: node.x + node.w - 16,
      cy: node.y + 16,
      r: 11,
      class: "map-count-dot",
    }),
    svgText(node.x + node.w - 16, node.y + 20, "", "map-count-text", "middle"),
  ) as SVGGElement;
}

function drawGraph(
  data: FactoryMapResponse,
  onOpen: (name: string) => void,
): Graph {
  const blueprint = data.blueprint as NonNullable<
    FactoryMapResponse["blueprint"]
  >;
  const layout = layoutBlueprint(blueprint);
  const stages = new Map(blueprint.stages.map((s) => [s.name, s]));
  const root = svg("svg", {
    class: "map-svg",
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    role: "group",
    "aria-label": `Blueprint of ${data.factory.name}: ${plural(blueprint.stages.length, "stage")}. Each stage is a button that opens its definition.`,
  }) as SVGSVGElement;
  const graph: Graph = {
    root,
    layout,
    boxes: new Map(),
    counts: new Map(),
    labels: new Map(),
  };
  root.appendChild(arrowMarkers());
  const containers = svg("g", { class: "map-scopes" });
  const nodes = svg("g", { class: "map-nodes" });
  const texts = svg("g", { class: "map-labels", "aria-hidden": "true" });
  const badges = svg("g", { class: "map-counts", "aria-hidden": "true" });
  for (const node of layout.nodes) {
    if (node.kind === "start" || node.kind === "end") {
      nodes.appendChild(drawTerminal(node));
      continue;
    }
    const stage = node.stage !== undefined ? stages.get(node.stage) : undefined;
    (node.kind === "scope" ? containers : nodes).appendChild(
      drawNode(node, stage, onOpen, graph),
    );
    texts.appendChild(drawText(node, nodeLines(node)));
    const badge = drawBadge(node);
    graph.counts.set(node.id, badge);
    badges.appendChild(badge);
  }
  // Scope containers first, then the transitions, then the boxes, then the text and the counts
  // above them: a line never hides a name, and the text never swallows a click.
  root.appendChild(containers);
  root.appendChild(drawEdges(layout));
  root.appendChild(nodes);
  root.appendChild(texts);
  root.appendChild(badges);
  return graph;
}

// ---------------------------------------------------------------------------
// The panels beside the graph
// ---------------------------------------------------------------------------

function diagnosticList(diagnostics: readonly DiagnosticView[]): HTMLElement {
  return h(
    "ul",
    { class: "map-diagnostics" },
    diagnostics.map((d) =>
      h(
        "li",
        { class: `map-diagnostic is-${d.severity}` },
        h("span", { class: `tag is-${d.severity}` }, d.severity),
        h("code", { class: "mono" }, d.code),
        h("span", {}, d.message),
        d.file !== undefined
          ? h(
              "span",
              { class: "muted mono small" },
              `${d.file}${d.pointer ?? ""}`,
            )
          : null,
      ),
    ),
  );
}

function readiness(data: FactoryMapResponse): HTMLElement {
  const r = data.readiness;
  const section = h(
    "section",
    {
      class: `map-panel map-readiness ${r.canRun ? "is-ready" : "is-blocked"}`,
      "aria-labelledby": "map-ready-title",
    },
    h(
      "h2",
      { id: "map-ready-title", class: "sub-title" },
      icon(r.canRun ? "check" : "error", 13),
      r.canRun
        ? "This machine can run this factory"
        : "This machine cannot run this factory yet",
    ),
  );
  if (r.canRun) {
    section.appendChild(
      h(
        "p",
        { class: "muted" },
        "Every role is mapped, every adapter is known, and every repository has a checkout that is there.",
      ),
    );
    return section;
  }
  if (r.renamed) {
    section.appendChild(
      h(
        "p",
        {},
        h("strong", {}, `factory.yaml now names it ${r.renamed.nowNamed}`),
        `, but it is registered as ${r.renamed.registeredAs}. Register it again from its folder:`,
      ),
    );
    section.appendChild(command("ofs register <path-to-factory>"));
  }
  for (const role of r.unmappedRoles) {
    section.appendChild(
      h(
        "p",
        {},
        h("strong", {}, `Role ${role.role} is not mapped`),
        ` — declared by ${role.workers.join(", ")}. Add it to roles in $OFS_HOME/config.yaml (docs/review.md).`,
      ),
    );
  }
  for (const adapter of r.missingAdapters) {
    section.appendChild(
      h(
        "p",
        {},
        h("strong", {}, `No adapter ${adapter.adapter}`),
        ` — used by ${adapter.workers.join(", ")}. Add it under adapters in the machine config.`,
      ),
    );
  }
  for (const checkout of r.missingCheckouts) {
    section.appendChild(
      h(
        "p",
        {},
        h(
          "strong",
          {},
          checkout.reason === "gone"
            ? `The checkout of ${checkout.repository} is gone`
            : `No checkout for ${checkout.repository}`,
        ),
        checkout.reason === "gone"
          ? " — the folder the machine config maps it to is not there any more."
          : "",
      ),
    );
    section.appendChild(command(checkout.command));
  }
  for (const other of r.other) section.appendChild(h("p", {}, other));
  return section;
}

/**
 * Who reviews: the candidates the review policy picks from, in the order it ranks them on this
 * machine. The reviewer is chosen for each task (by independence from the author's model), so the
 * first candidate is never shown as *the* reviewer (decision 191).
 */
function reviewerPlanBlock(
  plan: MapReviewerPlanView,
  options: { heading?: boolean } = {},
): HTMLElement {
  const candidates = (list: readonly MapReviewerCandidateView[]) =>
    h(
      "ol",
      { class: "reviewer-candidates" },
      list.map((c) =>
        h(
          "li",
          {},
          h(
            "span",
            { class: "mono" },
            `${c.adapter} · ${c.model}${c.reasoningLevel !== undefined ? ` · ${c.reasoningLevel}` : ""}`,
          ),
          h("span", { class: "muted small" }, ` family ${c.family}`),
        ),
      ),
    );
  return h(
    "div",
    { class: "reviewer-plan" },
    options.heading === true
      ? h("h3", { class: "map-stage-sub" }, "Who reviews")
      : null,
    h(
      "p",
      { class: "small" },
      "The reviewer is chosen for each task by the review policy",
      plan.role !== undefined
        ? h("span", { class: "muted" }, ` (role ${plan.role})`)
        : null,
      ": the most independent of the author’s model — another model family first, then another model of the same family, then the same model in a new session. Ties go to the first listed.",
    ),
    h(
      "p",
      { class: "muted small" },
      `Candidates on this machine, in that order (${plural(plan.candidates.length, "candidate")}):`,
    ),
    candidates(plan.candidates),
    plan.unmapped === true
      ? h(
          "p",
          { class: "muted small" },
          "This machine maps no role for this worker, so its own model is the only candidate.",
        )
      : null,
    plan.escalation !== undefined
      ? [
          h(
            "p",
            { class: "muted small" },
            "At high risk the escalation models review instead:",
          ),
          candidates(plan.escalation),
        ]
      : null,
    plan.escalationMissing === true
      ? h(
          "p",
          { class: "muted small" },
          "At high risk an escalation model would review, but no candidate names one on this machine: the models above review.",
        )
      : null,
  );
}

function workerList(data: FactoryMapResponse): HTMLElement {
  return h(
    "section",
    { class: "map-panel", "aria-labelledby": "map-workers-title" },
    h(
      "h2",
      { id: "map-workers-title", class: "sub-title" },
      "Workers",
      h("span", { class: "count-badge" }, String(data.workers.length)),
    ),
    h(
      "ul",
      { class: "map-workers" },
      data.workers.map((w) =>
        h(
          "li",
          { class: "map-worker" },
          h(
            "div",
            { class: "map-worker-head" },
            h("span", { class: "mono strong" }, w.id),
            w.role === "foreman"
              ? h("span", { class: "chip" }, "foreman")
              : null,
            w.declaredRole !== undefined
              ? h(
                  "span",
                  { class: `chip${w.roleMapped === false ? " is-warn" : ""}` },
                  `role ${w.declaredRole}${w.roleMapped === false ? " · not mapped here" : ""}`,
                )
              : null,
            w.local ? null : h("span", { class: "chip" }, "shared"),
          ),
          w.reviewers !== undefined
            ? reviewerPlanBlock(w.reviewers)
            : h(
                "p",
                { class: "map-worker-model mono small" },
                `${w.adapter} · ${w.model}${w.reasoningLevel !== undefined ? ` · ${w.reasoningLevel}` : ""}`,
              ),
          w.description !== undefined
            ? h("p", { class: "muted small" }, w.description)
            : null,
          w.sharedBase !== undefined
            ? h(
                "p",
                { class: "small" },
                "extends ",
                h("code", { class: "mono" }, w.sharedBase),
              )
            : null,
          h(
            "p",
            { class: "muted small" },
            w.runs.length > 0
              ? `runs ${w.runs.join(", ")}`
              : "runs nothing in this blueprint",
          ),
        ),
      ),
    ),
  );
}

function componentList(data: FactoryMapResponse): HTMLElement {
  const imported = (data.blueprint?.stages ?? []).filter(
    (s) => s.importedFrom !== undefined,
  );
  return h(
    "section",
    { class: "map-panel", "aria-labelledby": "map-extends-title" },
    h(
      "h2",
      { id: "map-extends-title", class: "sub-title" },
      "From extends",
      h("span", { class: "count-badge" }, String(data.components.length)),
    ),
    data.components.length === 0 && imported.length === 0
      ? h(
          "p",
          { class: "muted" },
          "Nothing in this factory comes from a shared component: every worker and every stage is written in its own folder.",
        )
      : h(
          "ul",
          { class: "map-components" },
          data.components.map((c) =>
            h(
              "li",
              {},
              h("span", { class: "chip" }, c.kind),
              h("code", { class: "mono" }, c.ref),
              h("span", { class: "muted" }, " resolved to "),
              h("code", { class: "mono strong" }, c.version),
              h("span", { class: "muted" }, " from "),
              h("code", { class: "mono" }, c.source),
            ),
          ),
        ),
    imported.length > 0
      ? h(
          "ul",
          { class: "map-components" },
          imported.map((s) =>
            h(
              "li",
              {},
              h("span", { class: "chip" }, "stage"),
              h("code", { class: "mono" }, s.name),
              h("span", { class: "muted" }, " came from "),
              h("code", { class: "mono" }, s.importedFrom ?? ""),
            ),
          ),
        )
      : null,
  );
}

function diagnosticsPanel(data: FactoryMapResponse): HTMLElement | null {
  if (data.diagnostics.length === 0) return null;
  const errors = data.diagnostics.filter((d) => d.severity === "error").length;
  return h(
    "section",
    { class: "map-panel", "aria-labelledby": "map-diag-title" },
    h(
      "h2",
      { id: "map-diag-title", class: "sub-title" },
      "Validation",
      h("span", { class: "count-badge" }, String(data.diagnostics.length)),
      errors > 0
        ? h(
            "span",
            { class: "tag is-error" },
            `${errors} error${errors === 1 ? "" : "s"}`,
          )
        : null,
    ),
    diagnosticList(data.diagnostics),
  );
}

// ---------------------------------------------------------------------------
// The stage panel
// ---------------------------------------------------------------------------

function textBlock(title: string, text: string): HTMLElement | null {
  // A long prompt scrolls inside its box, so the keyboard must be able to reach and scroll it.
  return text.trim() === ""
    ? null
    : h(
        "div",
        { class: "map-stage-block" },
        h("h3", { class: "map-stage-sub" }, title),
        h(
          "pre",
          {
            class: "text-block",
            tabindex: 0,
            role: "group",
            "aria-label": title,
          },
          text,
        ),
      );
}

function visitRow(visit: MapVisitView, now: string): HTMLElement {
  return h(
    "li",
    { class: "map-visit" },
    statusBadge(visit.status),
    h(
      "a",
      {
        href: `#/task/${visit.taskId}`,
        class: "mono",
        "data-key": `visit:${visit.taskId}:${visit.visit}`,
      },
      visit.taskId,
    ),
    h(
      "span",
      { class: "ellipsis map-visit-title", title: visit.title },
      visit.title,
    ),
    h(
      "span",
      { class: "muted nowrap", title: stamp(visit.at) },
      `visit ${visit.visit} · ${age(visit.at, now)} ago`,
    ),
  );
}

/** Where a rule comes from, in words. */
const RULE_SOURCE: Record<MapPermissionRuleView["from"], string> = {
  runtime: "the runtime",
  machine: "this machine",
  factory: "the factory",
};

/** One condition of a rule: the patterns it searches, or where the paths have to be. */
function ruleCondition(
  label: string,
  values: readonly string[] | undefined,
): HTMLElement | null {
  if (values === undefined || values.length === 0) return null;
  return h(
    "span",
    { class: "map-rule-cond" },
    h("span", { class: "muted" }, `${label} `),
    values.map((v, i) => h("code", { class: "mono" }, i > 0 ? ` ${v}` : v)),
  );
}

function permissionRule(
  rule: MapPermissionRuleView,
  index: number,
): HTMLElement {
  const conditions = [
    ruleCondition("kinds", rule.kinds),
    rule.location !== undefined
      ? h(
          "span",
          { class: "map-rule-cond" },
          h("span", { class: "muted" }, "paths "),
          h("code", { class: "mono" }, rule.location),
        )
      : null,
    ruleCondition("command matches", rule.commands),
    ruleCondition("tool matches", rule.tools),
    ruleCondition("path matches", rule.paths),
  ].filter(Boolean);
  return h(
    "li",
    { class: `map-rule is-${rule.action}` },
    h(
      "div",
      { class: "map-rule-head" },
      h("span", { class: "muted mono small" }, String(index + 1)),
      h("span", { class: `map-rule-action is-${rule.action}` }, rule.action),
      h("span", { class: "chip small" }, RULE_SOURCE[rule.from]),
    ),
    conditions.length > 0
      ? h("p", { class: "map-rule-conds small" }, conditions)
      : h("p", { class: "map-rule-conds small muted" }, "any request"),
    rule.reason !== undefined
      ? h("p", { class: "muted small" }, rule.reason)
      : null,
  );
}

/**
 * The permission policy the stage's agent answers tool requests under. It is the factory's policy:
 * `x-ofs` has no per-stage override, so the same one applies to every stage, and the panel says so.
 */
function permissionsBlock(
  permissions: FactoryMapResponse["permissions"],
): HTMLElement {
  const allow = permissions.rules.filter((r) => r.action === "allow").length;
  const deny = permissions.rules.length - allow;
  const layers = [
    permissions.machineReplaced
      ? "this machine replaced the runtime’s rules"
      : "",
    permissions.factoryReplaced
      ? "the factory replaced the rules before it"
      : "",
  ].filter(Boolean);
  return h(
    "div",
    { class: "map-stage-block" },
    h("h3", { class: "map-stage-sub" }, "Permissions"),
    h(
      "p",
      { class: "small" },
      h("strong", {}, `${permissions.default} by default`),
      h(
        "span",
        { class: "muted" },
        `, then ${plural(permissions.rules.length, "rule")} (${allow} allow, ${deny} deny). A matching deny wins over any matching allow.`,
      ),
    ),
    h(
      "p",
      { class: "muted small" },
      "The same policy answers for every stage of this factory: the runtime’s own, with the machine config’s and the factory’s overrides on top. Each decision an agent asked for is in the task timeline.",
    ),
    layers.length > 0 ? h("p", { class: "small" }, layers.join("; ")) : null,
    permissions.rules.length > 0
      ? ruleDisclosure(permissions.rules)
      : h(
          "p",
          { class: "muted small" },
          "No rule: the default answers every request.",
        ),
  );
}

/** The rules, open: the policy is what the agent may do, so it is not hidden behind a click. */
function ruleDisclosure(rules: readonly MapPermissionRuleView[]): HTMLElement {
  const details = h(
    "details",
    { class: "map-rules" },
    h("summary", {}, `The ${plural(rules.length, "rule")}, in order`),
    h(
      "ol",
      { class: "map-rule-list" },
      rules.map((rule, i) => permissionRule(rule, i)),
    ),
  );
  details.open = true;
  return details;
}

function stagePanel(
  stage: MapStageView,
  data: FactoryMapResponse,
  live: FactoryLiveResponse | undefined,
  visits: MapVisitView[] | undefined,
  onClose: () => void,
): HTMLElement {
  const here = live?.positions.filter((p) => p.stage === stage.name) ?? [];
  const counts = live?.stages[stage.name];
  const close = h(
    "button",
    {
      type: "button",
      class: "btn-quiet map-stage-close",
      "data-key": `close:${stage.name}`,
    },
    "Close",
  );
  close.addEventListener("click", onClose);
  const pairs: Array<[string, Child]> = [
    ["Scope", h("span", { class: "mono" }, stage.scope)],
    ["Worker", h("span", { class: "mono" }, stage.worker)],
    [
      "Runs on",
      stage.reviewers !== undefined
        ? h(
            "span",
            {},
            "the reviewer the review policy chooses for each task — see ",
            h("strong", {}, "Who reviews"),
            " below",
          )
        : h(
            "span",
            { class: "mono" },
            `${stage.adapter} · ${stage.model}${stage.reasoningLevel !== undefined ? ` · ${stage.reasoningLevel}` : ""}`,
          ),
    ],
    [
      "Session",
      h(
        "span",
        {},
        stage.session === "inline"
          ? "inline — in the run of the worker that drives the scope"
          : "child — a run of its own",
        h(
          "span",
          { class: "muted" },
          stage.conversation === "fresh"
            ? " · a fresh conversation on every visit"
            : " · one conversation per task and worker",
        ),
      ),
    ],
    [
      "Limits",
      `at most ${plural(stage.maxVisits, "visit")}, ${plural(stage.maxAttempts, "attempt")} per visit`,
    ],
  ];
  if (stage.importedFrom !== undefined)
    pairs.push(["From", h("code", { class: "mono" }, stage.importedFrom)]);
  if (stage.review)
    pairs.push([
      "Review",
      `a review stage; at most ${stage.review.maxDiffBytes} bytes of diff${stage.review.author !== undefined ? `, of ${stage.review.author}'s change` : ""}`,
    ]);
  if (stage.proofPlan)
    pairs.push([
      "Proof plan",
      `returned here; a person approves it at gate ${stage.proofPlan.gate} by answering ${stage.proofPlan.approve.join(" or ")}`,
    ]);
  if (stage.collectsEvidence)
    pairs.push([
      "Evidence",
      "collected in clean checkouts after the checks pass",
    ]);

  return h(
    "section",
    {
      class: "map-panel map-stage",
      id: "map-stage",
      tabindex: -1,
      "aria-labelledby": "map-stage-title",
    },
    h(
      "div",
      { class: "map-stage-head" },
      h(
        "h2",
        { id: "map-stage-title", class: "sub-title mono" },
        stageTitle(stage),
      ),
      h("span", { class: "chip" }, stage.kind),
      close,
    ),
    stage.description !== undefined ? h("p", {}, stage.description) : null,
    kv(pairs),
    stage.reviewers !== undefined
      ? h(
          "div",
          { class: "map-stage-block" },
          reviewerPlanBlock(stage.reviewers, { heading: true }),
        )
      : null,
    h(
      "div",
      { class: "map-stage-block" },
      h("h3", { class: "map-stage-sub" }, "Transitions"),
      h(
        "ul",
        { class: "map-edge-list" },
        stage.to.map((e) =>
          h(
            "li",
            {},
            h("span", { class: "mono strong" }, e.to),
            e.when !== undefined
              ? h("span", { class: "muted" }, ` when ${e.when}`)
              : h("span", { class: "muted" }, " — always"),
          ),
        ),
      ),
    ),
    textBlock("Prompt", stage.prompt),
    stage.inputs !== undefined ? textBlock("Inputs", stage.inputs) : null,
    stage.outputs !== undefined ? textBlock("Outputs", stage.outputs) : null,
    stage.outputSchema !== undefined
      ? textBlock("Output schema", JSON.stringify(stage.outputSchema, null, 2))
      : null,
    stage.checks.length > 0
      ? h(
          "div",
          { class: "map-stage-block" },
          h(
            "h3",
            { class: "map-stage-sub" },
            `Checks (${stage.checks.length})`,
          ),
          h(
            "ul",
            { class: "map-check-list" },
            stage.checks.map((c) =>
              h(
                "li",
                {},
                h("span", { class: "mono strong" }, c.name),
                h("code", { class: "mono" }, c.run),
                h("span", { class: "muted small" }, `${c.timeoutSeconds}s`),
              ),
            ),
          ),
        )
      : h("p", { class: "muted small" }, "No check runs after this stage."),
    stage.gates.length > 0
      ? h(
          "div",
          { class: "map-stage-block" },
          h("h3", { class: "map-stage-sub" }, `Gates (${stage.gates.length})`),
          h(
            "ul",
            { class: "map-gate-list" },
            stage.gates.map((g) =>
              h(
                "li",
                {},
                h("span", { class: "mono strong" }, g.name),
                h("span", { class: "chip" }, gateOpening(g)),
                g.when !== undefined
                  ? h("p", { class: "muted small" }, g.when)
                  : null,
                g.openIf !== undefined
                  ? h("code", { class: "mono" }, g.openIf)
                  : null,
                h("p", {}, g.prompt),
                h(
                  "p",
                  { class: "small" },
                  g.answers
                    ? [
                        "Answers: ",
                        ...g.answers.map((a) =>
                          h("span", { class: "chip mono" }, a),
                        ),
                      ]
                    : `Free text: ${g.outputs}`,
                ),
              ),
            ),
          ),
        )
      : h("p", { class: "muted small" }, "No gate on this stage."),
    permissionsBlock(data.permissions),
    h(
      "div",
      { class: "map-stage-block" },
      h("h3", { class: "map-stage-sub" }, "Recent visits"),
      h(
        "p",
        { class: "muted small" },
        counts
          ? `${plural(counts.here, "task")} here now · ${plural(counts.entries, "entry", "entries")} in the log`
          : "No task has entered this stage yet.",
      ),
      here.length > 0
        ? h(
            "ul",
            { class: "map-visit-list" },
            here.map((p) =>
              h(
                "li",
                { class: "map-visit" },
                statusBadge(p.status),
                h("a", { href: `#/task/${p.id}`, class: "mono" }, p.id),
                h("span", { class: "ellipsis map-visit-title" }, p.title),
                h("span", { class: "muted nowrap" }, "here now"),
              ),
            ),
          )
        : null,
      visits === undefined
        ? h("p", { class: "muted small" }, "Loading…")
        : visits.length > 0
          ? h(
              "ul",
              { class: "map-visit-list" },
              visits.map((v) => visitRow(v, live?.now ?? data.now)),
            )
          : h(
              "p",
              { class: "muted small" },
              "Nothing in the log for this stage.",
            ),
    ),
  );
}

// ---------------------------------------------------------------------------
// The text alternative
// ---------------------------------------------------------------------------

function textAlternative(
  data: FactoryMapResponse,
  onOpen: (name: string) => void,
): HTMLElement {
  const blueprint = data.blueprint as NonNullable<
    FactoryMapResponse["blueprint"]
  >;
  const list = h("ol", { class: "map-alt-list" });
  const rootStart = blueprint.scopes[0]?.start ?? [];
  const entry = h(
    "p",
    { class: "map-alt-start" },
    "The blueprint starts at ",
    ...rootStart.map((e, i) =>
      h(
        "span",
        {},
        i > 0 ? ", " : "",
        h("span", { class: "mono" }, e.to),
        e.when !== undefined ? ` when ${e.when}` : "",
      ),
    ),
    rootStart.length === 0
      ? h(
          "span",
          { class: "muted" },
          "nothing: the blueprint has no entry edge",
        )
      : null,
  );
  for (const { stage, scope } of readingOrder(blueprint)) {
    const open = h(
      "button",
      { type: "button", class: "map-alt-open mono" },
      stageTitle(stage),
    );
    open.addEventListener("click", () => onOpen(stage.name));
    list.appendChild(
      h(
        "li",
        { class: `map-alt-item depth-${Math.min(scope.depth, 3)}` },
        open,
        h(
          "span",
          { class: "muted small" },
          ` in scope ${scope.name} · ${stage.worker} ${stage.reviewers !== undefined ? "on the reviewer the review policy chooses per task" : `on ${stage.adapter} ${stage.model}`} · ${stage.session}${stage.conversation === "fresh" ? ", fresh session" : ""} · at most ${plural(stage.maxVisits, "visit")}`,
        ),
        h(
          "ul",
          { class: "map-alt-edges" },
          stage.to.map((e) =>
            h(
              "li",
              {},
              "goes to ",
              h("span", { class: "mono" }, e.to),
              e.when !== undefined ? ` when ${e.when}` : " always",
            ),
          ),
          stage.gates.map((g) =>
            h(
              "li",
              {},
              "gate ",
              h("span", { class: "mono" }, g.name),
              `: ${gateOpening(g)}`,
            ),
          ),
        ),
      ),
    );
  }
  return h(
    "details",
    { class: "map-alt" },
    h(
      "summary",
      {},
      `Stages and transitions as a list (${plural(blueprint.stages.length, "stage")})`,
    ),
    entry,
    list,
  );
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

interface Shown {
  factoryId: string;
  data: FactoryMapResponse;
  graph: Graph | undefined;
  /** Where the open stage's definition goes, at the top of the side column. */
  stageSlot: HTMLElement;
  live: FactoryLiveResponse | undefined;
  livePanel: HTMLElement;
  selected: string | undefined;
  /** The signature of what the stage panel currently shows (`stageSignature`). */
  shownStage: string;
  visits: Map<string, MapVisitView[]>;
  signal: AbortSignal;
}

let shown: Shown | undefined;

function writeAddress(factoryId: string, stage: string | undefined): void {
  const query = stage !== undefined ? `?stage=${enc(stage)}` : "";
  // replaceState does not fire hashchange: the view stays, only the address follows the selection.
  history.replaceState(null, "", `#/factory/${enc(factoryId)}${query}`);
}

function livePanel(state: Shown): HTMLElement {
  const positions = state.live?.positions ?? [];
  // The number is of the tasks in the list under it: unfinished tasks of this factory. A bare
  // badge beside a heading says nothing about what it counts.
  const panel = h(
    "section",
    { class: "map-panel", "aria-labelledby": "map-live-title" },
    h(
      "h2",
      { id: "map-live-title", class: "sub-title" },
      "Where the tasks are",
      h(
        "span",
        { class: "count-badge", title: "unfinished tasks of this factory" },
        String(positions.length),
      ),
      h(
        "span",
        { class: "count-what muted" },
        `${plural(positions.length, "unfinished task")} of this factory`,
      ),
    ),
  );
  if (state.live === undefined) {
    panel.appendChild(h("p", { class: "muted" }, "Loading…"));
    return panel;
  }
  if (positions.length === 0) {
    panel.appendChild(
      h(
        "p",
        { class: "muted" },
        "No task of this factory is in the blueprint right now.",
      ),
    );
    return panel;
  }
  panel.appendChild(
    h(
      "ul",
      { class: "map-visit-list" },
      positions.map((p) =>
        h(
          "li",
          { class: "map-visit" },
          statusBadge(p.status),
          h(
            "a",
            {
              href: `#/task/${p.id}`,
              class: "mono",
              "data-key": `here:${p.id}`,
            },
            p.id,
          ),
          h(
            "span",
            { class: "ellipsis map-visit-title", title: p.title },
            p.title,
          ),
          h("span", { class: "mono nowrap" }, p.stage),
          h(
            "span",
            { class: "muted nowrap" },
            p.since !== undefined
              ? `${age(p.since, state.live?.now ?? "")} in status`
              : "",
          ),
        ),
      ),
    ),
  );
  return panel;
}

/** Paints the live counts onto the drawing: a badge on each box, and the number in its label. */
function paintCounts(state: Shown): void {
  if (!state.graph) return;
  for (const [name, badge] of state.graph.counts) {
    const here = state.live?.stages[name]?.here ?? 0;
    badge.classList.toggle("is-on", here > 0);
    const text = badge.querySelector(".map-count-text");
    if (text) text.textContent = here > 0 ? String(here) : "";
    const box = state.graph.boxes.get(name);
    box?.classList.toggle("has-tasks", here > 0);
    const base = state.graph.labels.get(name) ?? "";
    box?.setAttribute(
      "aria-label",
      here > 0 ? `${base} ${plural(here, "task")} here now.` : base,
    );
  }
}

/** What the stage panel shows, as one string: a refresh that changes nothing leaves it alone. */
function stageSignature(state: Shown, name: string): string {
  return JSON.stringify([
    state.live?.stages[name] ?? null,
    state.live?.positions.filter((p) => p.stage === name) ?? [],
    state.visits.get(name) ?? null,
  ]);
}

function paintStage(state: Shown): void {
  for (const [name, box] of state.graph?.boxes ?? [])
    box.classList.toggle("is-selected", name === state.selected);
  const selected = state.selected;
  const stage =
    selected === undefined
      ? undefined
      : state.data.blueprint?.stages.find((s) => s.name === selected);
  if (!stage || selected === undefined) {
    state.shownStage = "";
    replace(state.stageSlot);
    return;
  }
  state.shownStage = stageSignature(state, selected);
  // Closing gives the keyboard back to the box the stage was opened from.
  const close = () => {
    select(undefined);
    state.graph?.boxes.get(selected)?.focus();
  };
  replace(
    state.stageSlot,
    stagePanel(
      stage,
      state.data,
      state.live,
      state.visits.get(selected),
      close,
    ),
  );
}

/** Repaints the stage panel only when what it shows has changed, keeping the keyboard where it was. */
function repaintStage(state: Shown): void {
  if (state.selected === undefined) return;
  if (stageSignature(state, state.selected) === state.shownStage) return;
  keepFocus(() => paintStage(state));
}

/** Loads the recent visits of the open stage. */
function loadVisits(state: Shown, stageName: string): void {
  void getJson<FactoryLiveResponse>(
    `/api/factory/${enc(state.factoryId)}/live?stage=${enc(stageName)}`,
  )
    .then((live) => {
      if (state.signal.aborted || shown !== state) return;
      state.visits.set(stageName, live.visits);
      repaintStage(state);
    })
    .catch(() => {
      if (shown !== state || state.visits.has(stageName)) return;
      state.visits.set(stageName, []);
      repaintStage(state);
    });
}

function select(
  stageName: string | undefined,
  options: { focus?: boolean } = {},
): void {
  const state = shown;
  if (!state) return;
  state.selected = stageName;
  writeAddress(state.factoryId, stageName);
  if (stageName !== undefined && !state.visits.has(stageName))
    loadVisits(state, stageName);
  paintStage(state);
  if (stageName !== undefined && options.focus !== false)
    document.getElementById("map-stage")?.focus({ preventScroll: true });
}

function zoomControls(graph: Graph, canvas: HTMLElement): HTMLElement {
  let index = ZOOM_ONE;
  const readout = h(
    "span",
    { class: "map-zoom-value", role: "status", "aria-live": "polite" },
    "100%",
  );
  const apply = (scale: number) => {
    graph.root.setAttribute(
      "width",
      String(Math.round(graph.layout.width * scale)),
    );
    graph.root.setAttribute(
      "height",
      String(Math.round(graph.layout.height * scale)),
    );
    readout.textContent = `${Math.round(scale * 100)}%`;
  };
  const step = (by: number) => {
    index = Math.min(ZOOMS.length - 1, Math.max(0, index + by));
    apply(ZOOMS[index] as number);
  };
  const fit = () => {
    const width = canvas.clientWidth - 24;
    const scale = width > 0 ? Math.min(1, width / graph.layout.width) : 1;
    index = ZOOMS.reduce(
      (best, z, i) =>
        Math.abs(z - scale) < Math.abs((ZOOMS[best] as number) - scale)
          ? i
          : best,
      0,
    );
    apply(scale);
  };
  const button = (
    label: string,
    name: "zoom-out" | "zoom-in" | "fit",
    fn: () => void,
  ) => {
    const b = h(
      "button",
      {
        type: "button",
        class: "btn-quiet map-zoom-btn",
        "aria-label": label,
        title: label,
      },
      icon(name, 13),
    );
    b.addEventListener("click", fn);
    return b;
  };
  const box = h(
    "div",
    { class: "map-zoom", role: "group", "aria-label": "Zoom" },
    button("Zoom out", "zoom-out", () => step(-1)),
    readout,
    button("Zoom in", "zoom-in", () => step(1)),
    button("Fit the graph to the window", "fit", fit),
  );
  // Start at a size that fits, so a large blueprint is whole on the first look.
  requestAnimationFrame(fit);
  return box;
}

function picker(data: FactoryMapResponse): HTMLElement {
  const select_ = h("select", { id: "map-factory", class: "select" });
  for (const f of data.factories) {
    const option = h("option", {}, f.name);
    option.value = f.id;
    if (f.id === data.factory.id) option.selected = true;
    select_.appendChild(option);
  }
  select_.addEventListener("change", () => {
    window.location.hash = `#/factory/${encodeURIComponent(select_.value)}`;
  });
  return h(
    "label",
    { class: "field", for: "map-factory" },
    h("span", { class: "field-label" }, "Factory"),
    select_,
  );
}

function paint(
  ctx: ViewContext,
  data: FactoryMapResponse,
  stage: string | undefined,
): Shown {
  const stageSlot = h("div", { class: "map-stage-slot" });
  const side = h("aside", {
    class: "map-side",
    "aria-label": "About this factory",
  });
  const state: Shown = {
    factoryId: data.factory.id,
    data,
    graph: undefined,
    stageSlot,
    live: undefined,
    livePanel: h("div", {}),
    selected: undefined,
    shownStage: "",
    visits: new Map(),
    signal: ctx.signal,
  };
  shown = state;

  const head = h(
    "div",
    { class: "view-head" },
    h("h1", { class: "view-title" }, "Factory map"),
    h("div", { class: "toolbar map-toolbar" }, picker(data)),
  );
  const canvas = h("div", {
    class: "map-canvas",
    tabindex: 0,
    role: "region",
    "aria-label": `Blueprint of ${data.factory.name}`,
  });
  const graphHead = h(
    "div",
    { class: "map-graph-head" },
    h(
      "h2",
      { class: "sub-title" },
      data.factory.name,
      data.factory.repositories.length > 0
        ? h(
            "span",
            { class: "muted mono small" },
            ` ${data.factory.repositories.join("  ")}`,
          )
        : null,
    ),
  );
  const graphSection = h(
    "section",
    { class: "map-graph", "aria-label": "Blueprint" },
    graphHead,
  );
  if (data.factory.description !== undefined)
    graphHead.appendChild(
      h("p", { class: "muted map-factory-desc" }, data.factory.description),
    );

  if (data.blueprint) {
    const graph = drawGraph(data, (name) => select(name));
    state.graph = graph;
    canvas.appendChild(graph.root);
    graphHead.appendChild(zoomControls(graph, canvas));
    graphSection.appendChild(canvas);
    graphSection.appendChild(textAlternative(data, (name) => select(name)));
  } else {
    graphSection.appendChild(
      h(
        "div",
        { class: "map-broken" },
        h(
          "h3",
          {},
          "This factory does not load or does not validate, so there is no graph to draw",
        ),
        h(
          "p",
          { class: "muted" },
          "Everything below is what validation says. Fix the factory files and the graph comes back.",
        ),
        command("ofs validate <path-to-factory>"),
        data.diagnostics.length > 0
          ? diagnosticList(data.diagnostics)
          : h(
              "p",
              { class: "muted" },
              "Validation reported nothing: the factory has no blueprint.",
            ),
      ),
    );
  }

  state.livePanel = livePanel(state);
  replace(
    side,
    stageSlot,
    readiness(data),
    state.livePanel,
    workerList(data),
    componentList(data),
    diagnosticsPanel(data),
  );
  replace(ctx.main, head, h("div", { class: "map-cols" }, graphSection, side));
  if (stage !== undefined) select(stage, { focus: false });
  return state;
}

function refreshLive(state: Shown): void {
  void getJson<FactoryLiveResponse>(`/api/factory/${enc(state.factoryId)}/live`)
    .then((live) => {
      if (state.signal.aborted || shown !== state) return;
      state.live = live;
      keepFocus(() => {
        const next = livePanel(state);
        state.livePanel.replaceWith(next);
        state.livePanel = next;
      });
      paintCounts(state);
      repaintStage(state);
      if (state.selected !== undefined) loadVisits(state, state.selected);
    })
    .catch(() => undefined);
}

export const factoryView: View = {
  id: "factory",
  nav: { label: "Map", href: "#/factory", icon: "map" },
  match: route(/^\/factory(?:\/(?<id>[^/?]+))?(?:\?(?<query>.*))?$/),
  /**
   * Another address of the same map: only the open stage changes, so the graph stays as it is.
   * `#/factory` with no id means the **first** registered factory, which is not always the one
   * shown, so it only counts as the same map when the shown factory is that first one.
   */
  update(params) {
    const state = shown;
    if (!state) return false;
    const wanted = params.id ?? state.data.factories[0]?.id;
    if (wanted === undefined || wanted !== state.factoryId) return false;
    const stage = new URLSearchParams(params.query ?? "").get("stage");
    select(stage ?? undefined, { focus: false });
    return true;
  },
  async render(ctx: ViewContext, params) {
    ctx.setTitle("Factory map");
    shown = undefined;
    const id = params.id;
    const stage =
      new URLSearchParams(params.query ?? "").get("stage") ?? undefined;
    let data: FactoryMapResponse;
    try {
      data = await getJson<FactoryMapResponse>(
        id !== undefined ? `/api/factory/${enc(id)}` : "/api/factory",
      );
    } catch (error) {
      replace(
        ctx.main,
        h("h1", { class: "view-title" }, "Factory map"),
        errorBox(error instanceof Error ? error.message : String(error)),
      );
      return;
    }
    if (ctx.signal.aborted) return;
    if (data.factories.length === 0) {
      replace(
        ctx.main,
        h("h1", { class: "view-title" }, "Factory map"),
        empty(
          "No factory is registered on this machine",
          "The map draws the blueprint of a registered factory: its stages, its transitions and the workers behind them.",
          ["ofs register <path-to-factory>"],
        ),
      );
      return;
    }
    ctx.setTitle(`${data.factory.name} · map`);
    const state = paint(ctx, data, stage);
    writeAddress(data.factory.id, stage);
    refreshLive(state);
    let pending = false;
    ctx.onAppend((messages) => {
      if (
        messages.length > 0 &&
        !messages.some((m) => m.factoryId === state.factoryId)
      )
        return;
      if (pending) return;
      pending = true;
      window.setTimeout(() => {
        pending = false;
        if (!ctx.signal.aborted && shown === state) refreshLive(state);
      }, 250);
    });
  },
};
