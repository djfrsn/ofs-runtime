/**
 * One factory's map, once it is loaded: the diagram and the list under it, and beside them the
 * open stage, whether this machine can run the factory, where the tasks are, the workers, what
 * `extends` resolved to and the validation diagnostics. It holds the open stage and moves the
 * keyboard when a stage opens or closes, never when new data arrives.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FactoryMapResponse } from "../../../../src/ui/server/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { replaceAddress, type Route } from "../../shell/routes.ts";
import { BlueprintSection } from "./blueprint-section.tsx";
import {
  Diagnostics,
  FromExtends,
  Readiness,
  Workers,
} from "./factory-facts.tsx";
import { LivePanel } from "./live-panel.tsx";
import type { DrawingState } from "./map-drawing.tsx";
import { factoryLiveSchema, factoryTriggersSchema } from "./schema.ts";
import { TriggersPanel } from "./triggers-panel.tsx";
import { LIVE_DEBOUNCE_MS, livePath, triggersPath } from "./words.ts";
import { focusStagePanel, StagePanel } from "./stage-panel.tsx";
import { mapAddress } from "./words.ts";

/** Where the keyboard goes after the open stage changes. */
type FocusMove =
  | { readonly to: "panel" }
  | { readonly to: "box"; readonly stage: string };

/**
 * The open stage: the address's `?stage=` whenever the address changes, and what the reader opens
 * or closes in between (which rewrites the address without making it a new one).
 */
function useOpenStage(route: Route) {
  const fromRoute = route.query.get("stage");
  const [picked, setPicked] = useState({ route, stage: fromRoute });
  const stage = picked.route === route ? picked.stage : fromRoute;
  const choose = useCallback(
    (next: string | null) => setPicked({ route, stage: next }),
    [route],
  );
  return [stage, choose] as const;
}

export function FactoryMap(props: {
  readonly data: FactoryMapResponse;
  readonly route: Route;
}) {
  const { data, route } = props;
  const id = data.factory.id;
  const live = useResource(livePath(id, null), factoryLiveSchema, {
    filter: { factoryId: id },
    debounceMs: LIVE_DEBOUNCE_MS,
  });
  const triggers = useResource(triggersPath(id), factoryTriggersSchema, {
    filter: { factoryId: id },
    debounceMs: LIVE_DEBOUNCE_MS,
    pollsOf: id,
  });
  const [selected, choose] = useOpenStage(route);
  const stages = useMemo(
    () => new Map((data.blueprint?.stages ?? []).map((s) => [s.name, s])),
    [data.blueprint],
  );
  const open = selected === null ? undefined : stages.get(selected);
  const boxes = useRef(new Map<string, SVGGElement>());
  const focusMove = useRef<FocusMove | null>(null);

  // The address says which factory and which stage are shown, in the factory's own id.
  const address = mapAddress(id, open === undefined ? null : open.name);
  useEffect(() => {
    // The map loads after its address was typed: `replaceAddress` never writes over the address
    // of a person who has gone to another view by then. Run again on a new route, so a link back
    // to `#/factory` writes the factory's own address.
    replaceAddress("factory", address);
  }, [address, route]);

  useEffect(() => {
    const move = focusMove.current;
    focusMove.current = null;
    if (move?.to === "panel") focusStagePanel();
    if (move?.to === "box") boxes.current.get(move.stage)?.focus();
  }, [selected]);

  const shown = open === undefined ? null : open.name;
  const onOpen = useCallback(
    (stage: string) => {
      // The stage already open: nothing changes, so the keyboard moves to its definition now.
      if (stage === shown) focusStagePanel();
      else focusMove.current = { to: "panel" };
      choose(stage);
    },
    [choose, shown],
  );
  const onClose = () => {
    if (open !== undefined) focusMove.current = { to: "box", stage: open.name };
    choose(null);
  };
  const here = useMemo(() => {
    const counts = live.kind === "ready" ? live.data.stages : {};
    return new Map(Object.entries(counts).map(([name, c]) => [name, c.here]));
  }, [live]);
  const state: DrawingState = {
    stages,
    here,
    selected: shown,
    onOpen,
    keepBox: (stage, box) => {
      if (box === null) boxes.current.delete(stage);
      else boxes.current.set(stage, box);
    },
  };

  return (
    <div
      data-slot="map-cols"
      className="grid items-start gap-md lg:grid-cols-[minmax(0,1fr)_var(--ofs-diagram-side-width)]"
    >
      <BlueprintSection data={data} state={state} />
      <aside
        aria-label="About this factory"
        data-slot="map-side"
        className="flex min-w-0 flex-col gap-sm [&>[data-slot=panel]]:mt-0"
      >
        {open === undefined ? null : (
          <StagePanel stage={open} data={data} live={live} onClose={onClose} />
        )}
        <Readiness data={data} />
        <LivePanel live={live} />
        <TriggersPanel triggers={triggers} />
        <Workers workers={data.workers} />
        <FromExtends data={data} />
        <Diagnostics diagnostics={data.diagnostics} />
      </aside>
    </div>
  );
}
