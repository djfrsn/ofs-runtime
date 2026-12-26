/** A few words about a control, shown while the pointer or the focus is on it. */
import { Tooltip as Base } from "@base-ui/react/tooltip";
import {
  type ReactElement,
  type RefObject,
  useId,
  useRef,
  useState,
} from "react";
import "./tooltip.css";

/** From a card to what it stands under, with the room every popup keeps. */
const CARD_GAP = 8;

/** Over or beside its control; a card hangs from the start of what it stands under. */
const placed = (
  side: "top" | "right" | "bottom",
  title: string | undefined,
  under: RefObject<HTMLElement | null> | undefined,
) => ({
  ...(title === undefined
    ? { side }
    : {
        side: "bottom" as const,
        align: "start" as const,
        sideOffset: CARD_GAP,
      }),
  ...(under !== undefined && { anchor: under }),
});

/** The heading of a card, over its words. */
const Heading = ({ title }: { readonly title: string | undefined }) =>
  title === undefined ? null : (
    <span className="kit-tooltip-title">{title}</span>
  );

export function Tooltip(props: {
  /** Never the only place something is said: a finger cannot hover. */
  readonly text: string;
  /** The control it is about, one that can take the focus. */
  readonly children: ReactElement;
  /** Beside its control, for one that stands over others in a column; or under it. */
  readonly side?: "top" | "right" | "bottom";
  /** Never shown, for a control that shows its words itself for now. */
  readonly disabled?: boolean;
  /** Keeps it shown, for the workbench. */
  readonly open?: boolean;
  /**
   * A press shows it and leaves it shown, for a button whose only work is to say this, and for a
   * switch whose words change with the press: a press on any other control hides its tooltip,
   * since the press did what the words were about.
   */
  readonly stays?: boolean;
  /**
   * Where it is drawn, for a control in a list that may hold nothing else, as a tab in its row:
   * an element outside that list. Beside the control without it.
   */
  readonly within?: RefObject<HTMLElement | null>;
  /** Asked as it is about to be shown, of its control: whether there is something to say. */
  readonly when?: (control: Element) => boolean;
  /** Escape hides it and is the page's too, which lets go of what is chosen with it. */
  readonly passesEscape?: boolean;
  /** A heading over the words: they are then a small card, under `under` where it is given. */
  readonly title?: string;
  /** Under the words of a card, quieter: why it says them. */
  readonly note?: string;
  readonly under?: RefObject<HTMLElement | null>;
}) {
  const { text, children, open = false } = props;
  const { side = "top", disabled = false, stays = false, title, when } = props;
  const [shown, setShown] = useState(false);
  const id = useId();
  const place = useRef<HTMLSpanElement>(null);
  if (text.trim() === "") return children;
  const visible = !disabled && (open || shown);
  return (
    <Base.Root
      open={visible}
      onOpenChange={(next, details) => {
        if (props.passesEscape === true && details.reason === "escape-key") {
          // Its own closing would keep the key from the page.
          details.cancel();
          details.allowPropagation();
        }
        const { trigger } = details;
        setShown(next && (trigger === undefined || (when?.(trigger) ?? true)));
      }}
      disabled={disabled}
    >
      <Base.Trigger
        render={children}
        closeOnClick={!stays}
        onClick={stays ? () => setShown(true) : undefined}
        aria-describedby={visible ? id : undefined}
      />
      {props.within === undefined && (
        <span ref={place} className="kit-tooltip-place" />
      )}
      <Base.Portal container={props.within ?? place}>
        <Base.Positioner
          className="kit-place"
          positionMethod="fixed"
          {...placed(side, title, props.under)}
        >
          <Base.Popup
            id={id}
            role="tooltip"
            className="kit-popup kit-tooltip"
            data-look={title === undefined ? undefined : "card"}
          >
            <Heading title={title} />
            {text}
            {props.note !== undefined && (
              <span className="kit-tooltip-note">{props.note}</span>
            )}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
