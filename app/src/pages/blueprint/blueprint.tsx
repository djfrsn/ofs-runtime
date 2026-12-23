/**
 * The Blueprint: the stages of one factory as a drawing, top down, and beside it a panel about
 * what is chosen. It reads the factory's files as the runtime reads them, and changes nothing.
 * What is chosen is in the address (`?at=`), so that it can be sent and the way back works.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Command } from "../../kit/command.tsx";
import { LoadingWord, Unavailable } from "../../kit/data-state.tsx";
import { Diagram, DiagramButton } from "../../kit/diagram.tsx";
import { CanvasPaper, Filled, Workspace } from "../../kit/inspector.tsx";
import { Heading, Text } from "../../kit/text.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { layoutBlueprint } from "./layout/layout.ts";
import { diagramOf } from "./model.ts";
import { Problems, ToFix } from "./pane-parts.tsx";
import { Pane } from "./panes.tsx";
import { type FactoryMapData, liveQuery, mapQuery } from "./reads.ts";

/** The page takes the whole page area: the canvas reaches its edges. */
export const fill = true;

const HERE = "http://control-room.invalid";

/** What is chosen, as the address has it. */
export const chosenIn = (address: string): string | undefined =>
  new URL(address, HERE).searchParams.get("at") ?? undefined;

export const addressOf = (factory: string, chosen: string | undefined) => {
  const page = pageAddress(factory, "blueprint");
  return chosen === undefined
    ? page
    : `${page}?at=${encodeURIComponent(chosen)}`;
};

/** In place of the drawing when the factory's files give none. */
function NoBlueprint({ map }: { readonly map: FactoryMapData }) {
  return (
    <CanvasPaper>
      <Heading
        level={2}
        look="card"
        text="The factory's files do not validate"
      />
      <Text text="So there is no blueprint to draw, and no task of this factory can start. Put right what is listed here, then check the files with this command, in the factory's folder. The page reads them again when it is opened." />
      <Command command="ofs validate ." />
      <Problems list={map.diagnostics} />
      <ToFix map={map} />
    </CanvasPaper>
  );
}

function Drawn(props: {
  readonly factory: string;
  readonly map: FactoryMapData;
  readonly blueprint: NonNullable<FactoryMapData["blueprint"]>;
}) {
  const { factory, map, blueprint } = props;
  const { ask, addresses } = useServices();
  const live = useQuery(liveQuery(ask, factory));
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const selected = chosenIn(address);
  const [open, setOpen] = useState(true);
  const drawing = useMemo(() => layoutBlueprint(blueprint), [blueprint]);
  const parts = useMemo(
    () => diagramOf(blueprint, drawing, live.data, selected),
    [blueprint, drawing, live.data, selected],
  );
  const select = (id: string | undefined) => {
    if (id !== undefined) setOpen(true);
    if (id !== selected) addresses.go(addressOf(factory, id));
  };
  // Escape lets go of what is chosen, wherever the focus is on the page.
  useEffect(() => {
    if (selected === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Escape first closes what lies over the page: a list, a dialog, a tooltip.
      if (document.querySelector('[role="dialog"], [role="tooltip"]') !== null)
        return;
      addresses.go(addressOf(factory, undefined));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected, addresses, factory]);
  return (
    <Workspace>
      <Diagram
        label={`The blueprint of ${map.factory.name}`}
        width={drawing.width}
        height={drawing.height}
        {...parts}
        selected={selected}
        onSelect={select}
        foot="Read-only · edit factory.yaml in your editor"
        corner={
          open ? undefined : (
            <DiagramButton
              label="Open the panel"
              icon="panel"
              onClick={() => setOpen(true)}
            />
          )
        }
      />
      {open && (
        <Pane
          map={map}
          blueprint={blueprint}
          drawing={drawing}
          live={live.data}
          liveFailed={live.isError}
          selected={selected}
          onSelect={select}
          onClose={() => setOpen(false)}
        />
      )}
    </Workspace>
  );
}

export function Page({ factory }: { readonly factory: string }) {
  const { ask } = useServices();
  const { data, isError, dataUpdatedAt } = useQuery(mapQuery(ask, factory));
  if (data === undefined && isError)
    return (
      <Filled>
        <CanvasPaper>
          <Unavailable
            what="The blueprint of this factory cannot be read."
            next="The server may have stopped, or the page and the server may be of two versions. Stop the control room and start it again."
            action={<Command command="ofs ui --next" />}
          />
        </CanvasPaper>
      </Filled>
    );
  if (data === undefined)
    return (
      <Filled>
        <CanvasPaper bare>
          <div role="status">
            <LoadingWord label="Loading the blueprint" />
          </div>
        </CanvasPaper>
      </Filled>
    );
  return (
    <Filled lastGood={isError ? new Date(dataUpdatedAt) : undefined}>
      {data.blueprint === undefined ? (
        <NoBlueprint map={data} />
      ) : (
        <Drawn factory={factory} map={data} blueprint={data.blueprint} />
      )}
    </Filled>
  );
}
