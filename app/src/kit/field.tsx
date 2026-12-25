/** A line of text a person types, and several lines, each with its label, hint and error. */
import { type ComponentPropsWithoutRef, type ReactNode, useId } from "react";
import { useDraft } from "./draft.ts";
import "./field.css";

export interface FieldText {
  readonly label: string;
  /** What to type, for someone who has not done it before. */
  readonly hint?: string | undefined;
  /** What is wrong and how to put it right. It takes the place of the hint. */
  readonly error?: string | undefined;
}

/** The line under a control: its error, or its hint. Its place is kept while it is empty. */
export function FieldNote(props: {
  readonly id: string;
  readonly hint: string | undefined;
  readonly error: string | undefined;
}) {
  const { id, hint, error } = props;
  return (
    <span id={id} className="kit-field-note" data-error={error !== undefined}>
      {error === undefined ? (
        hint
      ) : (
        <>
          <strong>Error:</strong> {error}
        </>
      )}
    </span>
  );
}

/** What a control is told about its note. */
export function describedBy(noteId: string, text: Omit<FieldText, "label">) {
  const { hint, error } = text;
  return {
    "aria-invalid": error !== undefined,
    "aria-describedby":
      hint === undefined && error === undefined ? undefined : noteId,
  };
}

function Frame(props: {
  readonly id: string;
  readonly text: FieldText;
  readonly children: ReactNode;
}) {
  const { id, text, children } = props;
  return (
    <div className="kit-field">
      <label className="kit-field-label" htmlFor={id}>
        {text.label}
      </label>
      {children}
      <FieldNote id={`${id}-note`} hint={text.hint} error={text.error} />
    </div>
  );
}

type InputProps = Omit<
  ComponentPropsWithoutRef<"input">,
  "className" | "id" | "type"
>;

/**
 * `keep` names the draft of the field: what is typed is kept in this browser under that name until
 * it is sent (`clearDraft`). A field of another type than text, a password above all, cannot have it.
 */
type Kept =
  | {
      readonly keep?: string | undefined;
      readonly type?: "text" | "search" | "url" | "tel";
    }
  | {
      readonly keep?: undefined;
      readonly type?: ComponentPropsWithoutRef<"input">["type"];
    };

export function TextField(props: FieldText & InputProps & Kept) {
  const { label, hint, error, keep, onChange, ...rest } = props;
  const id = useId();
  const draft = useDraft<HTMLInputElement>(keep, onChange);
  return (
    <Frame id={id} text={{ label, hint, error }}>
      <input
        type="text"
        {...rest}
        {...draft}
        {...describedBy(`${id}-note`, { hint, error })}
        id={id}
        className="kit-input"
      />
    </Frame>
  );
}

type AreaProps = Omit<
  ComponentPropsWithoutRef<"textarea">,
  "className" | "id"
> & {
  /** Names its draft, as `keep` of a `TextField` does. */
  readonly keep?: string | undefined;
};

export function TextArea(props: FieldText & AreaProps) {
  const { label, hint, error, keep, onChange, ...rest } = props;
  const id = useId();
  const draft = useDraft<HTMLTextAreaElement>(keep, onChange);
  return (
    <Frame id={id} text={{ label, hint, error }}>
      <textarea
        {...rest}
        {...draft}
        {...describedBy(`${id}-note`, { hint, error })}
        id={id}
        className="kit-input"
      />
    </Frame>
  );
}
