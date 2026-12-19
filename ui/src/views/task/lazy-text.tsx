/**
 * A long text of an event (a prompt, a reply, a check's output) behind a button: loaded only when
 * opened, a page at a time, with "Load more" while the server has more. A text of 0 bytes says
 * "no output" in words, never a button that offers 0 B. A reply's preview, which the server cuts
 * at 160 characters, is marked as cut and says how to read the rest.
 */
import { useState } from "react";
import type { TextRefView } from "../../../../src/ui/server/api-types.ts";
import { byteSize } from "../../format.ts";
import { useOnDemand } from "../../data/services.tsx";
import { Button } from "../../kit/button.tsx";
import { cx } from "../../kit/cx.ts";
import { Icon } from "../../kit/icons.tsx";
import { TextBlock } from "../../kit/text.tsx";

/** The size of a page this page asks for, in bytes. */
const PAGE_BYTES = 64 * 1024;

/**
 * The path of one text of one event of a task:
 * `/api/task/<id>/text/<event-id>?path=&offset=&limit=`, plain text a page at a time.
 */
export function textPath(taskId: string, eventId: string, at: string): string {
  const task = encodeURIComponent(taskId);
  const event = encodeURIComponent(eventId);
  return `/api/task/${task}/text/${event}?path=${encodeURIComponent(at)}`;
}

type Loaded =
  | { readonly kind: "idle" }
  | { readonly kind: "loading"; readonly text: string }
  | {
      readonly kind: "shown";
      readonly text: string;
      readonly total: number;
      readonly next: number | null;
    }
  | {
      readonly kind: "failed";
      readonly text: string;
      readonly message: string;
    };

const QUIET_BUTTON =
  "focus-ring inline-flex cursor-pointer items-center gap-2xs rounded-button frame-button border-transparent bg-transparent px-2xs text-sm text-ink-2 hover:bg-surface-alt";

function kilobytes(n: number): number {
  return Math.round(n / 1024);
}

function LoadedText(props: {
  readonly loaded: Loaded;
  readonly onMore: (offset: number) => void;
}) {
  const { loaded } = props;
  if (loaded.kind === "idle") return null;
  const status =
    loaded.kind === "loading"
      ? "Loading…"
      : loaded.kind === "failed"
        ? `Could not load: ${loaded.message}`
        : null;
  return (
    <div data-slot="lazy-text-out" className="mt-2xs w-full">
      {loaded.text === "" ? null : (
        <TextBlock mono height="tall">
          {loaded.text}
        </TextBlock>
      )}
      {status === null ? null : (
        <p role="status" className="m-0 mt-3xs text-sm text-muted">
          {status}
        </p>
      )}
      {loaded.kind === "shown" && loaded.next !== null ? (
        <MoreButton
          next={loaded.next}
          total={loaded.total}
          onMore={props.onMore}
        />
      ) : null}
    </div>
  );
}

function MoreButton(props: {
  readonly next: number;
  readonly total: number;
  readonly onMore: (offset: number) => void;
}) {
  const { next, total } = props;
  return (
    <p className="m-0 mt-3xs flex flex-wrap items-center gap-xs text-sm text-muted">
      <span data-slot="cut-mark">
        cut: {kilobytes(next)} of {kilobytes(total)} KB shown
      </span>
      <Button variant="quiet" onPress={() => props.onMore(next)}>
        Load more ({kilobytes(next)} of {kilobytes(total)} KB shown)
      </Button>
    </p>
  );
}

export function LazyText(props: {
  readonly taskId: string;
  readonly eventId: string;
  /** Where the text sits in the stored event: `payload.reply`, `payload.runs.0.output`. */
  readonly at: string;
  /** What the text is: "prompt", "reply", "output". */
  readonly label: string;
  readonly textRef: TextRefView | undefined;
}) {
  const onDemand = useOnDemand();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ kind: "idle" });
  if (props.textRef !== undefined && props.textRef.size === 0) {
    return (
      <span data-slot="lazy-text" className="text-sm text-muted">
        no {props.label}
      </span>
    );
  }
  const path = textPath(props.taskId, props.eventId, props.at);
  const load = (offset: number, before: string) => {
    setLoaded({ kind: "loading", text: before });
    void onDemand
      .text(`${path}&offset=${offset}&limit=${PAGE_BYTES}`)
      .then((page) => {
        if (page.kind === "failed") {
          setLoaded({ kind: "failed", text: before, message: page.message });
          return;
        }
        const { text, totalSize, nextOffset } = page.data;
        setLoaded({
          kind: "shown",
          text: before + text,
          // A text whose size the server does not say is as long as what came.
          total: totalSize ?? offset + text.length,
          next: nextOffset,
        });
      });
  };
  const toggle = () => {
    if (!open && loaded.kind === "idle") load(0, "");
    setOpen(!open);
  };
  const size =
    props.textRef === undefined ? "" : ` (${byteSize(props.textRef.size)})`;
  return (
    <div data-slot="lazy-text" className="contents">
      <button
        type="button"
        aria-expanded={open}
        className={QUIET_BUTTON}
        onClick={toggle}
      >
        <span className={cx("inline-flex", open && "rotate-90")}>
          <Icon name="chevron" size={12} />
        </span>
        Show {props.label}
        {size}
      </button>
      {open ? (
        <LoadedText
          loaded={loaded}
          onMore={(offset) =>
            load(offset, loaded.kind === "idle" ? "" : loaded.text)
          }
        />
      ) : null}
    </div>
  );
}

/** The first line of a reply as the server keeps it, marked as cut when it is not the whole text. */
export function Preview(props: { readonly textRef: TextRefView }) {
  const { preview, size } = props.textRef;
  if (preview === "") return null;
  const cut = new TextEncoder().encode(preview).length < size;
  return (
    <p
      data-slot="event-preview"
      className="m-0 mt-3xs min-w-0 text-sm break-words text-ink-2"
    >
      {preview}
      {cut ? (
        <span data-slot="cut-mark" className="text-muted">
          {" "}
          … cut here; “Show reply” reads all {byteSize(size)}
        </span>
      ) : null}
    </p>
  );
}
