/**
 * Beside a button that copies a text to paste elsewhere: that it is copied and what to do with it,
 * which goes by itself; or, where the browser refused, the text to copy by hand.
 */
import { Popover as Base } from "@base-ui/react/popover";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./icon.tsx";
import "./copied.css";

/** How long it is said. Not a motion: reduced motion leaves it. */
const SAID_FOR_MS = 6000;

/** What was to be copied, and at which control. */
export interface ToCopy {
  readonly at: HTMLElement;
  readonly text: string;
  /** What to do with it, in a sentence without its stop. */
  readonly next: string;
}

interface Came extends ToCopy {
  readonly copied: boolean;
}

/** Copies a text at a call; what came of it is what `Copied` says. */
export function useCopied() {
  const [came, say] = useState<Came>();
  const copy = async (asked: ToCopy) => {
    let copied = true;
    try {
      // Refused where the browser or the reader does not allow it, and absent without `https:`.
      await navigator.clipboard.writeText(asked.text);
    } catch {
      copied = false;
    }
    say({ ...asked, copied });
  };
  return {
    came,
    copy: (asked: ToCopy) => void copy(asked),
    close: () => say(undefined),
  };
}

function ByHand({ text }: { readonly text: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <textarea
      ref={field}
      className="kit-input kit-copied-text"
      readOnly
      rows={6}
      aria-label="The prompt"
      value={text}
      onFocus={() => field.current?.select()}
    />
  );
}

/** What came of it, in the popover. */
const Said = (props: { readonly came: Came; readonly title: string }) => {
  const { came, title } = props;
  return came.copied ? (
    <>
      <b id={title}>
        <Icon name="check" />
        Prompt copied
      </b>
      <p>{came.next}</p>
    </>
  ) : (
    <>
      <b id={title}>Copy this prompt</b>
      <ByHand text={came.text} />
    </>
  );
};

export function Copied(props: {
  readonly came: Came | undefined;
  readonly onClose: () => void;
}) {
  const { came, onClose } = props;
  const title = useId();
  // What it said stays drawn while it fades.
  const [last, keep] = useState(came);
  if (came !== undefined && came !== last) keep(came);
  const shown = came ?? last;
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (came?.copied !== true) return;
    const timer = setTimeout(() => close.current(), SAID_FOR_MS);
    return () => clearTimeout(timer);
  }, [came]);
  return (
    <>
      <span role="status" className="kit-spoken">
        {came?.copied === true && `Prompt copied. ${came.next}`}
      </span>
      {shown !== undefined && (
        <Base.Root
          open={came !== undefined}
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
        >
          <Base.Portal>
            <Base.Positioner
              className="kit-place kit-copied-place"
              anchor={shown.at}
            >
              <Base.Popup
                className="kit-popup kit-copied"
                aria-labelledby={title}
                // The button keeps the focus, unless there is a text to copy by hand.
                initialFocus={!shown.copied}
                finalFocus={() => shown.at}
              >
                <Said came={shown} title={title} />
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        </Base.Root>
      )}
    </>
  );
}
