/**
 * The Blueprint: the stages of one factory as a drawing, top down, and beside it a panel about
 * what is chosen. It reads the factory's files as the runtime reads them, and changes nothing.
 * What is chosen is in the address (`?at=`), so that it can be sent and the way back works.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "../../kit/button.tsx";
import {
  CanvasNotice,
  NoticeCard,
  NoticeFinding,
  NoticeRows,
} from "../../kit/canvas-notice.tsx";
import { Command } from "../../kit/command.tsx";
import { LoadingWord, Unavailable } from "../../kit/data-state.tsx";
import { Diagram, DiagramButton } from "../../kit/diagram.tsx";
import { CanvasPaper, Filled, Workspace } from "../../kit/inspector.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { checkpointsQuery, marksOf } from "./checkpoints.ts";
import { layoutBlueprint } from "./layout/layout.ts";
import { diagramOf, plural } from "./model.ts";
import { ToFix, toFixCount } from "./pane-parts.tsx";
import { Pane } from "./panes.tsx";
import {
  type DiagnosticData,
  type FactoryMapData,
  liveQuery,
  mapQuery,
} from "./reads.ts";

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

/** A button of the design that is not built: at its place, and off. */
const Later = (props: {
  readonly text: string;
  readonly look: "primary" | "secondary";
}) => (
  <Tooltip text="Not built yet">
    <Button look={props.look} aria-disabled>
      {props.text}
      <span className="kit-spoken">: not built yet</span>
    </Button>
  </Tooltip>
);

/** What the factory's files get wrong, each a row of a card. */
const rows = (list: readonly DiagnosticData[]) =>
  list.map((one) => (
    <NoticeFinding
      key={`${one.code} ${one.file} ${one.pointer} ${one.message}`}
      grave={one.severity === "error"}
      where={[one.file, one.pointer].filter(Boolean).join(" ")}
      message={one.message}
      code={one.code}
    />
  ));

/** In place of the drawing when the factory's files give none. */
function NoBlueprint({ map }: { readonly map: FactoryMapData }) {
  const errors = map.diagnostics.filter((one) => one.severity === "error");
  const warnings = map.diagnostics.filter((one) => one.severity !== "error");
  return (
    <CanvasNotice
      icon="blueprint"
      title="This blueprint can't be drawn"
      text={`The factory's files have ${plural(errors.length, "error")}. Put them right in your editor; the page reads the files again when it is opened. No task of this factory can start until then.`}
      actions={
        <>
          <Later text="Validate again" look="secondary" />
          <Later text="Open in editor" look="primary" />
        </>
      }
      note={
        <>
          Check the files with this command, in the factory's folder.
          <Command command="ofs validate ." />
        </>
      }
    >
      {errors.length > 0 && (
        <NoticeCard title="Errors" count={errors.length}>
          {rows(errors)}
        </NoticeCard>
      )}
      {warnings.length > 0 && (
        <NoticeCard title="Warnings" count={warnings.length}>
          {rows(warnings)}
        </NoticeCard>
      )}
      {toFixCount(map) > 0 && (
        <NoticeCard title="To fix on this machine" count={toFixCount(map)}>
          <NoticeRows>
            <ToFix map={map} />
          </NoticeRows>
        </NoticeCard>
      )}
    </CanvasNotice>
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
  const { data: checkpoints } = useQuery(checkpointsQuery(ask, factory));
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const selected = chosenIn(address);
  const [open, setOpen] = useState(true);
  const drawing = useMemo(() => layoutBlueprint(blueprint), [blueprint]);
  const parts = useMemo(
    () =>
      diagramOf(blueprint, drawing, live.data, selected, marksOf(checkpoints)),
    [blueprint, drawing, live.data, selected, checkpoints],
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
          checkpoints={checkpoints}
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
            action={<Command command="ofs ui" />}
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
