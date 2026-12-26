/**
 * The Blueprint: the stages of one factory as a drawing, top down, and beside it a panel about
 * what is chosen. It reads the factory's files as the runtime reads them, and changes nothing.
 * What is chosen is in the address (`?at=`), so that it can be sent and the way back works.
 */
import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "../../kit/button.tsx";
import {
  CanvasNotice,
  NoticeCard,
  NoticeFinding,
  NoticeRows,
} from "../../kit/canvas-notice.tsx";
import { Command } from "../../kit/command.tsx";
import { LoadingWord, Unavailable } from "../../kit/data-state.tsx";
import {
  Diagram,
  DiagramButton,
  focusDrawn,
  inDrawing,
} from "../../kit/diagram.tsx";
import { CanvasPaper, Filled, Workspace } from "../../kit/inspector.tsx";
import { tokenPx } from "../../kit/token.ts";
import { Tooltip } from "../../kit/tooltip.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { checkpointsQuery, marksOf } from "./checkpoints.ts";
import { layoutBlueprint } from "./layout/layout.ts";
import { readBlueprint } from "./layout/routes.ts";
import { chosenOf, closedBeside, diagramOf, plural, stageId } from "./model.ts";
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

/** The width that sets `--ofs-phone`: under it the panel lies under the drawing. */
const PHONE = 640;
/** Under this a canvas holds one column: a detour is then set in under its stage. */
const ONE_COLUMN = 620;
/** What the canvas keeps free at the two sides of a drawing in one column: on a phone nothing. */
const SIDES = { phone: 0, window: 16 } as const;

/**
 * The room for a drawing in one column; nothing where the canvas is wide enough for columns, or is
 * not measured. The panel's room is left out also while it is closed, so that opening it does not
 * draw everything anew.
 */
function columnRoom(whole: number): number | undefined {
  if (whole === 0) return undefined;
  const phone = window.innerWidth < PHONE;
  const canvas = whole - (phone ? 0 : tokenPx("size-inspector"));
  if (canvas >= ONE_COLUMN) return undefined;
  return canvas - (phone ? SIDES.phone : SIDES.window);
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
  const chosen = useMemo(
    () => chosenOf(blueprint, chosenIn(address)),
    [blueprint, address],
  );
  const [width, setWidth] = useState(0);
  const narrow = columnRoom(width);
  // On a phone the panel covers the drawing, so it is there for what is chosen.
  const [open, setOpen] = useState(
    () => window.innerWidth >= PHONE || chosen !== undefined,
  );
  const [all, setAll] = useState(false);
  const [pointed, setPointed] = useState<string>();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const reads = useMemo(() => readBlueprint(blueprint), [blueprint]);
  const closed = useMemo(
    () => closedBeside(blueprint, reads, folded, chosen),
    [blueprint, reads, chosen, folded],
  );
  const drawing = useMemo(
    () => layoutBlueprint(blueprint, { narrow, closed, reads }),
    [blueprint, narrow, closed, reads],
  );
  const parts = useMemo(
    () =>
      diagramOf(blueprint, reads, drawing, {
        live: live.data,
        chosen,
        all,
        pointed,
        checkpoints: marksOf(checkpoints),
      }),
    [blueprint, reads, drawing, live.data, chosen, all, pointed, checkpoints],
  );
  const go = (id: string | undefined) => {
    setPointed(undefined);
    if (id !== chosenIn(addresses.current()))
      addresses.go(addressOf(factory, id));
  };
  const select = (id: string | undefined) => {
    if (id !== undefined) setOpen(true);
    else if (window.innerWidth < PHONE) setOpen(false);
    // A scope or a group that is opened for a stage in it stays open after it.
    setFolded(closedBeside(blueprint, reads, closed, chosenOf(blueprint, id)));
    go(id);
  };
  // The row of the panel that was pressed goes with what the panel showed: the drawing has the focus.
  const fromPanel = useRef(false);
  const drawnId = chosen?.id;
  useEffect(() => {
    if (!fromPanel.current) return;
    fromPanel.current = false;
    if (drawnId !== undefined) focusDrawn(drawnId);
  }, [drawnId]);
  const toggle = (id: string) => {
    // A scope is known by its stage's name, a group by its id.
    const name =
      blueprint.stages.find((one) => stageId(one.name) === id)?.name ?? id;
    const next = new Set(closed);
    if (!next.delete(name)) next.add(name);
    setFolded(next);
    // What is chosen went into what was closed.
    if (closedBeside(blueprint, reads, next, chosen).size < next.size)
      go(undefined);
  };
  // Escape lets go of what is chosen, wherever the focus is on the page.
  useEffect(() => {
    if (drawnId === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Escape first closes what lies over the page: a list, a dialog, a tooltip. The words the
      // focus shows at a card are no such thing: they go with what is chosen. Nor is a toast, which
      // has the role of a dialog; one that has the focus is closed by the key itself.
      if (event.target instanceof Element && event.target.closest(".kit-toast"))
        return;
      const over = document.querySelectorAll(
        '[role="dialog"]:not(.kit-toast), [role="tooltip"]',
      );
      if ([...over].some((one) => !inDrawing(one))) return;
      setPointed(undefined);
      if (window.innerWidth < PHONE) setOpen(false);
      focusDrawn(drawnId);
      addresses.go(addressOf(factory, undefined));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawnId, addresses, factory]);
  return (
    <Workspace onWidth={setWidth}>
      <Diagram
        label={`The blueprint of ${map.factory.name}`}
        width={drawing.width}
        height={drawing.height}
        {...parts}
        headings={drawing.headings.map((at) => ({
          ...at,
          text: "Other starts",
        }))}
        selected={drawnId}
        onSelect={select}
        onToggle={toggle}
        all={{ on: all, onChange: setAll }}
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
          reads={reads}
          live={live.data}
          liveFailed={live.isError}
          checkpoints={checkpoints}
          chosen={chosen}
          onSelect={(id) => {
            fromPanel.current = true;
            select(id);
          }}
          onPoint={setPointed}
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
