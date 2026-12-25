/**
 * The name of a record, and the pencil beside it that opens it for writing in its own place: Enter
 * saves it, Escape leaves it as it was.
 */
import {
  type ComponentPropsWithRef,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { describedBy, FieldNote } from "./field.tsx";
import { Popover } from "./overlay.tsx";
import "./record-name.css";
import { RecordIcon } from "./record-icon.tsx";
import { STANDS_IN } from "./title.tsx";

/** What the pencil does, whose accessible name is `label`. */
export type Rename = { readonly label: string } & (
  | {
      /** It is not known yet whether the name may be changed: off for that moment. */
      readonly may: undefined;
    }
  | {
      readonly may: false;
      /** What opens beside the pencil in place of the field: why not, and what does it. */
      readonly instead: ReactNode;
    }
  | {
      readonly may: true;
      /** The name as it is, and nothing for a record that has none. */
      readonly value: string;
      /** What the record is called without a name, shown in the empty field. */
      readonly without: string;
      /** The most characters a name may have: they are counted beside the field's label. */
      readonly most: number;
      readonly sending: boolean;
      /** Why the last name was not taken. The field stays open under it. */
      readonly refused: string | undefined;
      /** Saves it; `saved` runs once the record has it. */
      readonly save: (name: string, saved: () => void) => void;
      /** Open from the start, with what is written in it, for the workbench. */
      readonly open?: string;
    }
);

/** The pencil, at the size the design has it: smaller than the kit's button with an icon. */
const Pencil = (
  props: Omit<ComponentPropsWithRef<"button">, "className" | "children"> & {
    readonly label: string;
  },
) => {
  const { label, ...rest } = props;
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      className="ofs-record-name-edit"
    >
      <RecordIcon name="edit" />
    </button>
  );
};

function EditName(props: {
  readonly title: ReactNode;
  readonly rename: Extract<Rename, { may: true }>;
}) {
  const { title, rename } = props;
  const { label, value, without, most, sending, refused, save } = rename;
  // What is written, while the field is open.
  const [written, write] = useState(rename.open);
  // A refusal is of the name that was sent from this field, not of one from before it was opened.
  const [sent, setSent] = useState(rename.open !== undefined);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const note = useId();
  const input = useId();
  const counted = useId();
  if (written === undefined)
    return (
      <>
        {title}
        <Pencil
          ref={button}
          label={label}
          onClick={() => {
            // Drawn at once, so that the field is there to take the focus.
            flushSync(() => {
              setSent(false);
              write(value);
            });
            field.current?.focus();
            field.current?.select();
          }}
        />
      </>
    );
  // Counted as the runtime counts them: a character of two units, as an emoji, is one.
  const count = [...written].length;
  // Only a name from before or from elsewhere is over it: the field takes no more than it may have.
  const over = count - most;
  const close = () => {
    const focused = document.activeElement === field.current;
    flushSync(() => write(undefined));
    if (focused) button.current?.focus();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    if (written.trim() === value) return close();
    if (over > 0) return;
    setSent(true);
    save(written, close);
  };
  const leave = (event: KeyboardEvent) => {
    // Escape also ends the writing of a character; and a name that was sent is not taken back.
    if (event.key !== "Escape" || event.nativeEvent.isComposing || sending)
      return;
    event.stopPropagation();
    close();
  };
  const said = {
    hint: sending ? "Saving…" : "Enter saves, Escape leaves it as it was",
    error:
      over > 0
        ? `a title is at most ${most} characters: take ${over} out`
        : sent && !sending
          ? refused
          : undefined,
  };
  return (
    <>
      <span className="kit-spoken">{title}</span>
      <form className="ofs-record-name-form" noValidate onSubmit={submit}>
        <span className="ofs-record-name-head">
          <label htmlFor={input}>Title</label>
          <span
            id={counted}
            className="ofs-record-name-count"
            data-over={over > 0 || undefined}
          >
            {count}/{most}
            <span className="kit-spoken"> characters</span>
          </span>
        </span>
        <input
          ref={field}
          id={input}
          type="text"
          className="kit-input"
          maxLength={most + written.length - count}
          autoComplete="off"
          placeholder={without}
          value={written}
          readOnly={sending}
          aria-busy={sending || undefined}
          onChange={(event) => write(event.target.value)}
          onKeyDown={leave}
          {...describedBy(note, said, counted)}
        />
        <FieldNote id={note} {...said} />
      </form>
    </>
  );
}

/** The name, and its pencil where `rename` says there is one. */
export function RecordName(props: {
  readonly title: string;
  /** All the record is known by: the title of its name. */
  readonly known: string;
  /** The name is none yet: the start of the request stands in for it. */
  readonly standIn?: boolean | undefined;
  readonly rename: Rename | undefined;
}) {
  const { title, known, standIn = false, rename } = props;
  const name = (
    <h1
      title={standIn ? `${known}\n${STANDS_IN}` : known}
      data-stand-in={standIn || undefined}
    >
      {title}
      {standIn && <span className="kit-spoken">, no title yet</span>}
    </h1>
  );
  if (rename?.may === true)
    return (
      <div className="ofs-record-page-name">
        <EditName title={name} rename={rename} />
      </div>
    );
  return (
    <div className="ofs-record-page-name">
      {name}
      {rename !== undefined &&
        (rename.may === undefined ? (
          <Pencil label={rename.label} aria-disabled />
        ) : (
          <Popover
            title={rename.label}
            trigger={<Pencil label={rename.label} />}
          >
            {rename.instead}
          </Popover>
        ))}
    </div>
  );
}
