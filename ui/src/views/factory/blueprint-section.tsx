/**
 * The diagram's section: the factory's name, repositories and description, the zoom, the drawing
 * in a frame that scrolls both ways (the page itself never does), and the list under it. A factory
 * that does not load or does not validate has no diagram: its diagnostics stand where the diagram
 * would, with the `ofs validate` command.
 */
import { type RefObject, useMemo, useRef } from "react";
import type {
  FactoryMapResponse,
  MapBlueprintView,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { CommandBox } from "../../kit/command.tsx";
import { SectionTitle, Verbatim } from "../../kit/text.tsx";
import { BlueprintList } from "./blueprint-list.tsx";
import { DiagnosticList } from "./factory-facts.tsx";
import type { GraphLayout } from "./layout/geometry.ts";
import { layoutBlueprint } from "./layout/map-layout.ts";
import { type DrawingState, MapDrawing } from "./map-drawing.tsx";
import { useZoom, ZoomControls } from "./zoom.tsx";

function Diagram(props: {
  readonly name: string;
  readonly blueprint: MapBlueprintView;
  readonly layout: GraphLayout;
  readonly scale: number;
  readonly frame: RefObject<HTMLDivElement | null>;
  readonly state: DrawingState;
}) {
  const { blueprint } = props;
  return (
    <>
      <div
        ref={props.frame}
        tabIndex={0}
        role="region"
        aria-label={`Blueprint of ${props.name}`}
        data-slot="map-canvas"
        className="focus-ring mt-sm max-h-(--ofs-diagram-height) overflow-auto rounded-sm frame border-line bg-surface-alt max-lg:max-h-(--ofs-diagram-height-narrow)"
      >
        <MapDrawing
          layout={props.layout}
          scale={props.scale}
          label={`Blueprint of ${props.name}: ${plural(blueprint.stages.length, "stage")}. Each stage is a button that opens its definition.`}
          state={props.state}
        />
      </div>
      <BlueprintList blueprint={blueprint} onOpen={props.state.onOpen} />
    </>
  );
}

function Broken(props: { readonly data: FactoryMapResponse }) {
  const { diagnostics } = props.data;
  return (
    <div
      data-slot="map-broken"
      className="mt-sm rounded-sm frame border-accent-line bg-accent-tint p-md [&>[data-slot=section-title]]:mt-0 [&>[data-slot=section-title]]:text-accent-ink"
    >
      <SectionTitle level={3}>
        This factory does not load or does not validate, so there is no graph to
        draw
      </SectionTitle>
      <p className="m-0 text-muted">
        Everything below is what validation says. Fix the factory files and the
        graph comes back.
      </p>
      <CommandBox command="ofs validate <path-to-factory>" />
      {diagnostics.length > 0 ? (
        <DiagnosticList diagnostics={diagnostics} />
      ) : (
        <p className="m-0 mt-xs text-muted">
          Validation reported nothing: the factory has no blueprint.
        </p>
      )}
    </div>
  );
}

export function BlueprintSection(props: {
  readonly data: FactoryMapResponse;
  readonly state: DrawingState;
}) {
  const { data } = props;
  const { factory, blueprint } = data;
  const layout = useMemo(
    () => (blueprint === undefined ? null : layoutBlueprint(blueprint)),
    [blueprint],
  );
  const frame = useRef<HTMLDivElement>(null);
  const zoom = useZoom(layout?.width ?? 0, frame);
  return (
    <section
      aria-label="Blueprint"
      data-slot="map-graph"
      className="min-w-0 rounded-card frame-card border-card-line bg-card p-card shadow-elevated"
    >
      <div
        data-slot="map-graph-head"
        className="flex flex-wrap items-baseline gap-x-md gap-y-xs [&>[data-slot=section-title]]:my-0"
      >
        <SectionTitle>
          <span>
            <Verbatim>{factory.name}</Verbatim>
            {factory.repositories.length > 0 ? (
              <span className="font-mono text-sm text-muted">
                {" "}
                <Verbatim>{factory.repositories.join("  ")}</Verbatim>
              </span>
            ) : null}
          </span>
        </SectionTitle>
        {factory.description === undefined ? null : (
          <p className="m-0 flex-[1_1_15rem] text-sm text-muted">
            {factory.description}
          </p>
        )}
        {layout === null ? null : <ZoomControls zoom={zoom} />}
      </div>
      {blueprint === undefined || layout === null ? (
        <Broken data={data} />
      ) : (
        <Diagram
          name={factory.name}
          blueprint={blueprint}
          layout={layout}
          scale={zoom.scale}
          frame={frame}
          state={props.state}
        />
      )}
    </section>
  );
}
