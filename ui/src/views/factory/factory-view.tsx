/**
 * The factory map (`#/factory`, `#/factory/<id>`, `?stage=<name>`): the blueprint of one
 * registered factory as a diagram, with the factory picker, where its tasks are now, and the
 * definition of the open stage beside it. `#/factory` is the first registered factory.
 *
 * The open stage is in the address so it can be linked to. Opening or closing one rewrites the
 * address in place (`replaceAddress`), as the current page does: the view stays as it is,
 * nothing scrolls, and the keyboard goes to the stage's definition, and back to its box on close.
 * The blueprint is drawn once; only the live layer follows this factory's events.
 */
import { useState } from "react";
import type { FactoryMapResponse } from "../../../../src/ui/server/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { ErrorBox } from "../../kit/alert.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { SelectField } from "../../kit/fields.tsx";
import { ViewTitle } from "../../kit/text.tsx";
import type { Route } from "../../shell/routes.ts";
import { useDocumentTitle } from "../../shell/title.tsx";
import { FactoryMap } from "./factory-map.tsx";
import { factoryMapSchema } from "./schema.ts";

function Head(props: { readonly data: FactoryMapResponse | null }) {
  const { data } = props;
  return (
    <div
      data-slot="view-head"
      className="mb-md flex flex-wrap items-end gap-x-lg gap-y-xs"
    >
      <ViewTitle>Factory map</ViewTitle>
      {data === null || data.factories.length === 0 ? null : (
        <SelectField
          id="map-factory"
          label="Factory"
          value={data.factory.id}
          options={data.factories.map((f) => ({ value: f.id, label: f.name }))}
          onChange={(id) => {
            window.location.hash = `#/factory/${encodeURIComponent(id)}`;
          }}
        />
      )}
    </div>
  );
}

function NoFactory() {
  return (
    <EmptyState
      title="No factory is registered on this machine"
      text="The map draws the blueprint of a registered factory: its stages, its transitions and the workers behind them."
      commands={["ofs register <path-to-factory>"]}
    />
  );
}

const FIRST = "/api/factory";

/** The path of one factory's map. */
function mapPath(id: string): string {
  return `${FIRST}/${encodeURIComponent(id)}`;
}

/** Whether `data` is the map the address means: that factory's, or the first one's. */
function fitsRoute(
  data: FactoryMapResponse | null,
  id: string | null,
): data is FactoryMapResponse {
  if (data === null) return false;
  if (id !== null) return data.factory.id === id;
  const first = data.factories[0];
  return first === undefined || data.factory.id === first.id;
}

/**
 * Which factory the address means, and its map, loaded once (the blueprint does not follow the
 * feed). `#/factory` asks `/api/factory`, which answers with the first registered factory, and
 * asks nothing more once that is shown. The map already shown stays on screen while another
 * loads, so a click on the navigation's Map keeps the diagram as it is.
 */
function useShownMap(route: Route) {
  const [last, setLast] = useState<{
    readonly path: string;
    readonly data: FactoryMapResponse;
  } | null>(null);
  const id = route.id;
  const path =
    id !== null
      ? mapPath(id)
      : last !== null && fitsRoute(last.data, null)
        ? last.path
        : FIRST;
  const map = useResource(path, factoryMapSchema, { follow: false });
  const ready = map.kind === "ready" ? map.data : null;
  if (fitsRoute(ready, id) && ready !== last?.data)
    setLast({ path, data: ready });
  const shown = fitsRoute(ready, id)
    ? ready
    : last !== null && fitsRoute(last.data, id)
      ? last.data
      : null;
  return { shown, failed: map.kind === "failed" ? map.message : null };
}

export function FactoryView(props: { readonly route: Route }) {
  const { shown, failed } = useShownMap(props.route);
  const named = shown !== null && shown.factories.length > 0;
  useDocumentTitle(named ? `${shown.factory.name} · map` : null);
  if (shown === null)
    return (
      <>
        <Head data={null} />
        {failed === null ? (
          <p className="text-muted">Loading the map…</p>
        ) : (
          <ErrorBox title="The map could not be loaded" message={failed} />
        )}
      </>
    );
  if (!named)
    return (
      <>
        <Head data={null} />
        <NoFactory />
      </>
    );
  return (
    <>
      <Head data={shown} />
      <FactoryMap key={shown.factory.id} data={shown} route={props.route} />
    </>
  );
}
