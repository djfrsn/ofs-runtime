/** The name of a draft or a lane as a field, in its place. Enter and leaving it save, Escape does not. */
import { useEffect, useRef, useState } from "react";

export function NameField(props: {
  readonly label: string;
  /** What it is called now; empty for one that is new. */
  readonly name: string;
  readonly look: string;
  /** Saves the name; false when it was refused, and what was typed then stays. */
  readonly onSave: (name: string) => Promise<boolean>;
  /** `here` when the reader is still at the field, and not gone on; `saved` is the name that was saved. */
  readonly onDone: (here: boolean, saved?: string) => void;
}) {
  const { label, look, onSave, onDone } = props;
  // An agent may rename it meanwhile: a name nobody typed is not written over that.
  const [was] = useState(props.name);
  const [name, write] = useState(was);
  const ended = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const save = async (here: boolean) => {
    if (ended.current) return;
    ended.current = true;
    const next = name.trim();
    if (next === "" || next === was) return onDone(here);
    if (await onSave(next)) return onDone(here, next);
    ended.current = false;
  };
  return (
    <input
      ref={field}
      className={`kit-input ${look}`}
      aria-label={label}
      maxLength={200}
      value={name}
      onChange={({ target }) => write(target.value)}
      onBlur={() => void save(false)}
      onKeyDown={(event) => {
        if (event.key === "Enter") void save(true);
        if (event.key !== "Escape") return;
        event.stopPropagation();
        ended.current = true;
        onDone(true);
      }}
    />
  );
}
