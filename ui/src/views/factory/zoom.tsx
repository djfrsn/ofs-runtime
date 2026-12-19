/**
 * Zoom: shrink the diagram, enlarge it, or fit it to the width of its frame. It opens fitted, so
 * a large blueprint is whole on the first look; zoom changes the drawing and never the page. The
 * readout says the scale to a screen reader as it changes.
 */
import { type RefObject, useCallback, useEffect, useState } from "react";
import { Button } from "../../kit/button.tsx";

/** The zoom steps, and which of them is 100%. */
const ZOOMS = [0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.5];
const ZOOM_ONE = 4;

interface Zoom {
  /** The step the buttons move from. */
  readonly index: number;
  readonly scale: number;
}

/** The step nearest to a scale, so the buttons move on from a fitted size. */
function nearest(scale: number): number {
  let best = 0;
  ZOOMS.forEach((z, i) => {
    if (Math.abs(z - scale) < Math.abs((ZOOMS[best] ?? 1) - scale)) best = i;
  });
  return best;
}

export interface ZoomControl {
  readonly scale: number;
  readonly step: (by: number) => void;
  readonly fit: () => void;
}

/** The zoom of a drawing `width` units wide inside `frame`; fitted again when the width changes. */
export function useZoom(
  width: number,
  frame: RefObject<HTMLElement | null>,
): ZoomControl {
  const [zoom, setZoom] = useState<Zoom>({ index: ZOOM_ONE, scale: 1 });
  const fit = useCallback(() => {
    const room = (frame.current?.clientWidth ?? 0) - 24;
    const scale = room > 0 && width > 0 ? Math.min(1, room / width) : 1;
    setZoom({ index: nearest(scale), scale });
  }, [width, frame]);
  useEffect(() => fit(), [fit]);
  const step = useCallback((by: number) => {
    setZoom((now) => {
      const index = Math.min(ZOOMS.length - 1, Math.max(0, now.index + by));
      return { index, scale: ZOOMS[index] ?? 1 };
    });
  }, []);
  return { scale: zoom.scale, step, fit };
}

type ZoomIconName = "zoom-out" | "zoom-in" | "fit";

/** A magnifier with a minus or a plus, or four corners: icons the kit does not have yet. */
function ZoomIcon(props: { readonly name: ZoomIconName }) {
  const stroke = "fill-none stroke-current [stroke-width:1.6]";
  return (
    <svg
      viewBox="0 0 16 16"
      width={13}
      height={13}
      aria-hidden="true"
      focusable="false"
      data-slot="icon"
      data-icon={props.name}
      className="inline-block flex-none align-middle [stroke-linecap:round]"
    >
      {props.name === "fit" ? (
        <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" className={stroke} />
      ) : (
        <>
          <circle cx={7} cy={7} r={4.5} className={stroke} />
          <path d="M10.3 10.3 14 14M5 7h4" className={stroke} />
          {props.name === "zoom-in" ? (
            <path d="M7 5v4" className={stroke} />
          ) : null}
        </>
      )}
    </svg>
  );
}

function zoomButton(label: string, name: ZoomIconName, press: () => void) {
  return (
    <Button variant="quiet" label={label} title={label} onPress={press}>
      <ZoomIcon name={name} />
    </Button>
  );
}

export function ZoomControls(props: { readonly zoom: ZoomControl }) {
  const { zoom } = props;
  return (
    <div
      role="group"
      aria-label="Zoom"
      data-slot="map-zoom"
      className="ml-auto inline-flex items-center gap-3xs"
    >
      {zoomButton("Zoom out", "zoom-out", () => zoom.step(-1))}
      <span
        role="status"
        aria-live="polite"
        data-slot="map-zoom-value"
        className="min-w-12 text-center font-mono text-sm text-muted"
      >
        {Math.round(zoom.scale * 100)}%
      </span>
      {zoomButton("Zoom in", "zoom-in", () => zoom.step(1))}
      {zoomButton("Fit the graph to the window", "fit", zoom.fit)}
    </div>
  );
}
