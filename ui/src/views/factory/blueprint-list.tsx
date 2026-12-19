/**
 * The blueprint as an ordered list under the diagram (**Stages and transitions as a list**),
 * scope by scope: every stage with its worker, model, session and visit limit, each transition
 * with its condition in full, and how each gate opens. The drawing is never the only way to read
 * the blueprint, and no text a box had to clip is lost. Each entry opens the same stage panel.
 */
import type {
  MapBlueprintView,
  MapEdgeView,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { cx } from "../../kit/cx.ts";
import { Disclosure } from "../../kit/text.tsx";
import { readingOrder } from "./layout/map-layout.ts";
import { gateOpening, stageTitle } from "./words.ts";

const INDENT = ["", "ml-lg", "ml-2xl", "ml-12"] as const;

function Entry(props: { readonly edges: readonly MapEdgeView[] }) {
  const { edges } = props;
  return (
    <p data-slot="map-list-start" className="m-0 mt-xs mb-2xs text-ink-2">
      The blueprint starts at{" "}
      {edges.length === 0 ? (
        <span className="text-muted">
          nothing: the blueprint has no entry edge
        </span>
      ) : (
        edges.map((e, i) => (
          <span key={`${e.to}:${e.when ?? ""}`}>
            {i > 0 ? ", " : ""}
            <span className="font-mono">{e.to}</span>
            {e.when === undefined ? "" : ` when ${e.when}`}
          </span>
        ))
      )}
    </p>
  );
}

export function BlueprintList(props: {
  readonly blueprint: MapBlueprintView;
  readonly onOpen: (stage: string) => void;
}) {
  const { blueprint } = props;
  return (
    <div data-slot="map-list-frame" className="mt-md frame-t border-line pt-xs">
      <Disclosure
        slot="map-list"
        summary={`Stages and transitions as a list (${plural(blueprint.stages.length, "stage")})`}
      >
        <Entry edges={blueprint.scopes[0]?.start ?? []} />
        <ol data-slot="map-list-stages" className="m-0 pl-xl">
          {readingOrder(blueprint).map(({ stage, scope }) => (
            <li
              key={stage.name}
              data-slot="map-list-stage"
              className={cx("my-xs", INDENT[Math.min(scope.depth, 3)] ?? "")}
            >
              <button
                type="button"
                onClick={() => props.onOpen(stage.name)}
                className="focus-ring cursor-pointer rounded-sm bg-transparent p-0 font-mono font-semibold text-ink underline decoration-line-strong hover:decoration-current"
              >
                {stageTitle(stage)}
              </button>
              <span className="text-sm text-muted">
                {` in scope ${scope.name} · ${stage.worker} ${
                  stage.reviewers === undefined
                    ? `on ${stage.adapter} ${stage.model}`
                    : "on the reviewer the review policy chooses per task"
                } · ${stage.session}${
                  stage.conversation === "fresh" ? ", fresh session" : ""
                } · at most ${plural(stage.maxVisits, "visit")}`}
              </span>
              <ul
                data-slot="map-list-edges"
                className="m-0 mt-3xs list-none pl-lg text-sm text-muted"
              >
                {stage.to.map((e) => (
                  <li key={`to:${e.to}:${e.when ?? ""}`}>
                    goes to <span className="font-mono">{e.to}</span>
                    {e.when === undefined ? " always" : ` when ${e.when}`}
                  </li>
                ))}
                {stage.gates.map((g) => (
                  <li key={`gate:${g.name}`}>
                    gate <span className="font-mono">{g.name}</span>
                    {`: ${gateOpening(g)}`}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </Disclosure>
    </div>
  );
}
