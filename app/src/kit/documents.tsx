/**
 * A document of a task, shown apart from the page. A document is a page a person or an agent
 * wrote. It is never part of this page: an HTML document stands in a frame whose `sandbox` lets
 * its own scripts run and gives it nothing else (no origin of the page, no form, no way out of the
 * frame), from an address that serves it under a policy of its own
 * (docs/decisions/document-scripts.md); any other document is text.
 */
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button, IconButton } from "./button.tsx";
import "./documents.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { type Language, useHighlight } from "./syntax.ts";
import { Pieces } from "./syntax-text.tsx";
import { Tooltip } from "./tooltip.tsx";

/** The kinds of document that can fill the page. The one place that says it. */
const EXPANDABLE: ReadonlySet<string> = new Set(["html"]);

export const canExpand = (kind: string): boolean => EXPANDABLE.has(kind);

/** What lies over the page and takes the first Escape for itself. */
const LIES_OVER = "[role=menu], [role=listbox], [role=dialog]:not(.kit-toast)";

/** A part of the page that was scrolled, and to where. */
interface Stood {
  readonly part: Element;
  readonly top: number;
  readonly left: number;
  /** For a part of the document itself: where it came to stand when the document was expanded. */
  readonly landed?: number;
}

/** What is scrolled on the page: a part that is not shown for a while forgets it. */
function scrolledOn(shown: Element): readonly Stood[] {
  const page = shown.closest("main") ?? shown;
  return [page, ...page.querySelectorAll("*")]
    .filter((part) => part.scrollTop !== 0 || part.scrollLeft !== 0)
    .map((part) => ({ part, top: part.scrollTop, left: part.scrollLeft }));
}

/** A higher box may have less to scroll. Who scrolls on in it from there has moved it. */
const landing = (one: Stood): Stood =>
  one.part.closest(".ofs-documents-shown") === null
    ? one
    : { ...one, landed: one.part.scrollTop };

export interface Expanded {
  readonly on: boolean;
  /** Of the region the document is in. */
  readonly region: RefObject<HTMLElement | null>;
  /** Of the button that expands it and puts it back. */
  readonly button: RefObject<HTMLButtonElement | null>;
  readonly turn: (on: boolean) => void;
}

/**
 * Whether the open document fills the page area. Escape puts it back, wherever the focus is on the
 * page; a key pressed inside the document's frame stays there. When it is put back the page stands
 * where it stood, with the focus on the button.
 */
export function useExpanded(): Expanded {
  const [on, setOn] = useState(false);
  const region = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const stood = useRef<readonly Stood[]>(undefined);
  const turn = (next: boolean) => {
    if (next && region.current !== null)
      stood.current = scrolledOn(region.current);
    setOn(next);
  };
  useLayoutEffect(() => {
    if (stood.current === undefined) return;
    if (on) {
      stood.current = stood.current.map(landing);
      return;
    }
    for (const { part, top, left, landed } of stood.current) {
      if (landed !== undefined && landed !== part.scrollTop) continue;
      part.scrollTop = top;
      part.scrollLeft = left;
    }
    stood.current = undefined;
    button.current?.focus({ preventScroll: true });
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest(".kit-toast"))
        return;
      if (document.querySelector(LIES_OVER) === null) setOn(false);
    };
    // On its way down: what lies over the page is still there to be seen.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [on]);
  return { on, region, button, turn };
}

/** The button that lets a document fill the page, and then puts it back. */
export const ExpandButton = (props: {
  readonly expanded: Expanded;
  /** The document's name. */
  readonly about: string;
}) => {
  const { on, button, turn } = props.expanded;
  return (
    <span className="ofs-documents-expand">
      <Button
        ref={button}
        size="small"
        title={on ? "Shrink (Esc)" : undefined}
        onClick={() => turn(!on)}
      >
        <RecordIcon name={on ? "shrink" : "expand"} />
        {on ? "Shrink" : "Expand"}
        <span className="kit-spoken">: {props.about}</span>
      </Button>
    </span>
  );
};

interface StripMark {
  readonly icon: RecordIconName;
  readonly label: string;
  readonly onPress: () => void;
}

/** Beside a document that fills the page: a mark for each part of the page it took the place of. */
export const DocumentStrip = (props: {
  readonly label: string;
  readonly marks: readonly StripMark[];
}) => (
  <nav className="ofs-documents-strip" aria-label={props.label}>
    {props.marks.map(({ icon, label, onPress }) => (
      <Tooltip key={label} text={label}>
        <IconButton
          framed
          label={label}
          icon={<RecordIcon name={icon} />}
          onClick={onPress}
        />
      </Tooltip>
    ))}
  </nav>
);

/** A document that is open in the place of the timeline, and over it the way back to the task. */
export function OpenDocument(props: {
  /** The accessible name of the region it is in. */
  readonly label: string;
  readonly onBack: () => void;
  /** It fills the page, with this strip beside it: the way back to the task is then in the strip. */
  readonly strip?: ReactNode;
  readonly region?: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}) {
  const expanded = props.strip !== undefined;
  const back = useRef<HTMLButtonElement>(null);
  // Chosen from a list that stands below the page on a phone: what was opened comes into view.
  // The braces matter: a browser may answer the call with a promise, which is no clean-up.
  useEffect(() => {
    void back.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <section
      ref={props.region}
      className="ofs-documents"
      aria-label={props.label}
      data-expanded={expanded ? true : undefined}
    >
      {!expanded && (
        <button
          ref={back}
          type="button"
          className="ofs-documents-back"
          onClick={props.onBack}
        >
          <RecordIcon name="back" />
          Back to task
        </button>
      )}
      {props.children}
      {props.strip}
    </section>
  );
}

/**
 * A document that is shown: its name, what is known of it and what can be done with it; under that
 * how it is shown; then the document (`children`), and under it what is said of this version.
 */
export const DocumentShown = (props: {
  readonly name: string;
  /** What is known of it: its kind, its version, when it was attached. */
  readonly facts: string;
  /** At the end of the name's line: its versions, and the ways to have it outside the page. */
  readonly actions?: ReactNode;
  /** How it is shown: at which width, and as what. */
  readonly tools?: ReactNode;
  /** Said at the end of the tools when the document stands in a frame of its own. */
  readonly safe?: string | undefined;
  /** Under the document: who made this version, and what can be done between versions. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="ofs-documents-shown" role="group" aria-label={props.name}>
    <div className="ofs-documents-bar">
      <span className="ofs-documents-name" title={props.name}>
        {props.name}
      </span>
      <span className="ofs-documents-facts">{props.facts}</span>
      {props.actions !== undefined && (
        <span className="ofs-documents-actions">{props.actions}</span>
      )}
    </div>
    {(props.tools !== undefined || props.safe !== undefined) && (
      <div className="ofs-documents-tools">
        {props.tools}
        {props.safe !== undefined && (
          <span className="ofs-documents-safe">
            <RecordIcon name="lock" />
            {props.safe}
          </span>
        )}
      </div>
    )}
    {props.children}
    {props.foot !== undefined && (
      <div className="ofs-documents-foot">{props.foot}</div>
    )}
  </div>
);

/**
 * A way to have the document outside the page: by itself in a tab of its own, or as a file. It
 * looks like the buttons beside it and is a link, so the browser does what it says.
 */
export const DocumentWay = (props: {
  readonly href: string;
  readonly text: string;
  /** The document's name, read to who does not see where the link stands. */
  readonly about: string;
  /** The name of the file it is saved as; without it, it opens in a tab of its own. */
  readonly saveAs?: string;
}) => (
  <a
    className="kit-button"
    data-look="secondary"
    data-size="small"
    href={props.href}
    {...(props.saveAs === undefined
      ? { target: "_blank", rel: "noopener noreferrer" }
      : { download: props.saveAs })}
  >
    <RecordIcon name={props.saveAs === undefined ? "outside" : "download"} />
    {props.text}
    <span className="kit-spoken">
      : {props.about}
      {props.saveAs === undefined && " (opens in a new tab)"}
    </span>
  </a>
);

/** How wide the document is shown: as on a phone, on a tablet, or as wide as there is room. */
export type DocumentWidth = "phone" | "tablet" | "desktop";

/**
 * The widths of a document that fills the page, in pixels; a desktop is as wide as there is room,
 * and no narrower than this. The first two are also the most of one that does not
 * (`tokens/parts/documents.css`).
 */
const WIDE = {
  phone: 340,
  tablet: 768,
  desktop: 1280,
} satisfies Record<DocumentWidth, number>;

/** How wide the document is laid out, and how much smaller it is drawn. */
export interface DocumentFit {
  readonly width: number;
  readonly scale: number;
}

/** What fits in `room` pixels; undefined until the room was measured. */
export function fitOf(
  kind: DocumentWidth,
  room: number,
): DocumentFit | undefined {
  if (room <= 0) return undefined;
  const width = kind === "desktop" ? Math.max(WIDE.desktop, room) : WIDE[kind];
  return { width, scale: Math.min(1, room / width) };
}

/** `1638 px`, or `1280 px · 72%` where it is drawn smaller. */
function fitText({ width, scale }: DocumentFit): string {
  if (scale === 1) return `${width} px`;
  return `${width} px · ${Math.min(99, Math.round(scale * 100))}%`;
}

/** The size a document that fills the page is shown at, among its tools. */
export const DocumentSize = (props: { readonly fit: DocumentFit }) => (
  <span className="ofs-documents-size">{fitText(props.fit)}</span>
);

/** The width a document can have on its canvas: without the room and the edge around it. */
function roomIn(canvas: HTMLElement): number {
  const { paddingLeft, paddingRight } = getComputedStyle(canvas);
  const device = canvas.firstElementChild;
  const edge =
    device instanceof HTMLElement ? device.offsetWidth - device.clientWidth : 0;
  const around =
    (parseFloat(paddingLeft) || 0) + (parseFloat(paddingRight) || 0);
  return canvas.clientWidth - around - edge;
}

/** The custom properties `documents.css` reads of a document that is fitted. */
interface Fitted extends CSSProperties {
  readonly "--document-width": string;
  readonly "--document-scale": number;
}

const fitted = ({ width, scale }: DocumentFit): Fitted => ({
  "--document-width": `${width}px`,
  "--document-scale": scale,
});

/**
 * What an HTML document stands on, at the width that is chosen; a phone has its edge drawn. One that
 * fills the page says its room (`onRoom`) and is given what fits in it.
 */
export function DocumentCanvas(props: {
  readonly width: DocumentWidth;
  readonly fit?: DocumentFit | undefined;
  /** Told at once and at every change, while it is given. */
  readonly onRoom?: ((room: number) => void) | undefined;
  readonly children: ReactNode;
}) {
  const { width, fit, onRoom } = props;
  const canvas = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = canvas.current;
    if (box === null || onRoom === undefined) return;
    const measure = () => onRoom(roomIn(box));
    measure();
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, [onRoom, width]);
  return (
    <div
      ref={canvas}
      className="ofs-documents-canvas"
      data-width={width}
      data-fitted={fit === undefined ? undefined : true}
      style={fit && fitted(fit)}
    >
      <div className="ofs-documents-device">{props.children}</div>
    </div>
  );
}

/**
 * An HTML page in a frame. A task's document lets its own scripts run and gets nothing else
 * (`runs="scripts"`): `allow-scripts` alone, so it has no origin (no cookie, no storage, nothing
 * of this page), no form, no new window and no way to the window above it, and its address serves
 * it under a policy that lets it fetch nothing. A page the runtime writes itself (the reviews, the
 * evidence sheet) holds no script and keeps the empty sandbox.
 */
export const DocumentFrame = (props: {
  readonly title: string;
  readonly src: string;
  readonly runs?: "scripts";
}) => (
  <iframe
    className="ofs-documents-frame"
    title={props.title}
    src={props.src}
    sandbox={props.runs === "scripts" ? "allow-scripts" : ""}
    referrerPolicy="no-referrer"
    loading="lazy"
  />
);

/** A document that is text, as text: never as markup. */
export const DocumentText = (props: {
  readonly text: string;
  readonly label: string;
}) => (
  // It scrolls by itself, so the keyboard reaches it.
  <pre className="ofs-documents-text" aria-label={props.label} tabIndex={0}>
    {props.text}
  </pre>
);

/** What a document is written in, as text in the colours of its language once the highlighter is here. */
export function DocumentSource(props: {
  readonly text: string;
  readonly label: string;
  readonly language: Language;
}) {
  const { text, language } = props;
  const highlight = useHighlight([language]);
  const lines = text.split("\n");
  const read = highlight?.(lines, language);
  return (
    <pre
      className="ofs-documents-text kit-syntax"
      aria-label={props.label}
      data-source
      tabIndex={0}
    >
      {lines.map((line, at) => (
        <Fragment key={`line ${at + 1}`}>
          {at > 0 && "\n"}
          <Pieces text={line} pieces={read?.[at]} />
        </Fragment>
      ))}
    </pre>
  );
}

/** What is said in place of a document: that it loads, or that it cannot be read. */
export const DocumentSaid = (props: { readonly text: string }) => (
  <p className="ofs-documents-said" role="status">
    {props.text}
  </p>
);
