/**
 * The factory map (`#/factory`, `#/factory/<id>`, `?stage=<name>`): the blueprint of one
 * registered factory as a diagram, with the factory picker, where its tasks are now, and the
 * definition of the open stage beside it. `#/factory` is the first registered factory.
 *
 * The open stage is in the address so it can be linked to. Opening or closing one rewrites the
 * address in place (`history.replaceState`), as the current page does: the view stays as it is,
 * nothing scrolls, and the keyboard goes to the stage's definition, and back to its box on close.
 * Everything reloads on a new event and keeps the reader's place.
 */
import "./factory.css";
import { useState } from "react";
import type { FactoryMapResponse } from "../../../../src/ui/web/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { ErrorBox } from "../../kit/alert.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { ViewTitle } from "../../kit/text.tsx";
import type { Route } from "../../shell/routes.ts";
import { FactoryPicker } from "./factory-picker.tsx";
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
        <FactoryPicker factories={data.factories} current={data.factory.id} />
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

/**
 * Which factory the address means, and its map. `#/factory` means the first registered factory:
 * once the map is known, the first factory's own address is read, and the map already shown stays
 * on screen while it loads, so a click on the navigation's Map keeps the diagram as it is.
 */
function useShownMap(route: Route) {
  const [last, setLast] = useState<FactoryMapResponse | null>(null);
  const wanted = route.id ?? last?.factories[0]?.id ?? null;
  const path =
    wanted === null
      ? "/api/factory"
      : `/api/factory/${encodeURIComponent(wanted)}`;
  const map = useResource(path, factoryMapSchema);
  const fits = (data: FactoryMapResponse | null): data is FactoryMapResponse =>
    data !== null && (wanted === null || data.factory.id === wanted);
  const ready = map.kind === "ready" ? map.data : null;
  if (fits(ready) && ready !== last) setLast(ready);
  const shown = fits(ready) ? ready : fits(last) ? last : null;
  return { shown, failed: map.kind === "failed" ? map.message : null };
}

export function FactoryView(props: { readonly route: Route }) {
  const { shown, failed } = useShownMap(props.route);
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
  if (shown.factories.length === 0)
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
