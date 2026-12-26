/**
 * The criteria of a task in the form that answers a gate: each as a row with its id, where a person
 * removes one, changes its words or adds one. The rows only say what is asked for; the answer
 * carries the single changes, and the list changes when the server has taken it.
 */
import { type FormEvent, useId, useState } from "react";
import "./gate-card.css";
import { Button } from "./button.tsx";
import { TextField } from "./field.tsx";

export interface Criterion {
  readonly id: string;
  readonly text: string;
}

/** What a person asked for and has not sent: ids to remove, new words by id, and texts to add. */
export interface CriteriaDraft {
  readonly removed: readonly string[];
  readonly changed: Readonly<Record<string, string>>;
  readonly added: readonly string[];
}

export const NO_CHANGES: CriteriaDraft = {
  removed: [],
  changed: {},
  added: [],
};

/** How many single changes a draft holds; a criterion that is removed is not also changed. */
export const changesIn = (draft: CriteriaDraft) =>
  draft.removed.length +
  Object.keys(draft.changed).filter((id) => !draft.removed.includes(id))
    .length +
  draft.added.length;

/** One criterion of the list: its words, or the field that changes them. */
function Row(props: {
  readonly criterion: Criterion;
  readonly unmet: boolean;
  readonly draft: CriteriaDraft;
  readonly onChange: (draft: CriteriaDraft) => void;
}) {
  const { criterion, draft, onChange } = props;
  const { id } = criterion;
  const [editing, setEditing] = useState(false);
  const removed = draft.removed.includes(id);
  const words = draft.changed[id];
  const [typed, setTyped] = useState(words ?? criterion.text);
  const without = () =>
    Object.fromEntries(
      Object.entries(draft.changed).filter(([one]) => one !== id),
    );
  const keep = (event: FormEvent) => {
    event.preventDefault();
    const text = typed.trim();
    const same = text === "" || text === criterion.text;
    onChange({
      ...draft,
      changed: same ? without() : { ...without(), [id]: text },
    });
    if (same) setTyped(criterion.text);
    setEditing(false);
  };
  const state = removed ? "removed" : words === undefined ? "kept" : "changed";
  return (
    <li className="ofs-criterion" data-state={state}>
      <span className="ofs-criterion-id">{id}</span>
      {editing ? (
        <form className="ofs-criterion-edit" onSubmit={keep}>
          <TextField
            label={`The words of ${id}`}
            value={typed}
            autoComplete="off"
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button type="submit" size="small">
            Done
          </Button>
        </form>
      ) : (
        <>
          <span className="ofs-criterion-text">
            {/* New words were judged by nobody. */}
            {props.unmet && words === undefined && <b>Not met: </b>}
            {words ?? criterion.text}
            {state !== "kept" && (
              <span className="ofs-criterion-mark">· {state}</span>
            )}
          </span>
          <span className="ofs-criterion-acts">
            {!removed && (
              <Button
                look="ghost"
                size="small"
                aria-label={`Change ${id}`}
                onClick={() => setEditing(true)}
              >
                Change
              </Button>
            )}
            <Button
              look="ghost"
              size="small"
              aria-label={removed ? `Keep ${id}` : `Remove ${id}`}
              onClick={() =>
                onChange({
                  ...draft,
                  removed: removed
                    ? draft.removed.filter((one) => one !== id)
                    : [...draft.removed, id],
                })
              }
            >
              {removed ? "Keep" : "Remove"}
            </Button>
          </span>
        </>
      )}
    </li>
  );
}

/** The field that adds one criterion to the draft. */
function Add(props: { readonly onAdd: (text: string) => void }) {
  const [text, setText] = useState("");
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() === "") return;
    props.onAdd(text.trim());
    setText("");
  };
  return (
    <form className="ofs-criterion-edit" onSubmit={add}>
      <TextField
        label="Add a criterion"
        value={text}
        autoComplete="off"
        placeholder="Given …, when …, then …"
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" size="small">
        Add
      </Button>
    </form>
  );
}

export function CriteriaEdit(props: {
  /** Over the rows: what the list is. */
  readonly label: string;
  /** Under the label: what an answer does with the changes. */
  readonly note: string;
  readonly list: readonly Criterion[];
  /** The ids of those the last review found not met. */
  readonly unmet?: readonly string[] | undefined;
  readonly draft: CriteriaDraft;
  readonly onChange: (draft: CriteriaDraft) => void;
}) {
  const { list, draft, onChange } = props;
  const id = useId();
  return (
    <div role="group" className="ofs-criteria" aria-labelledby={id}>
      <h3 id={id} className="ofs-criteria-label">
        {props.label}
      </h3>
      <p className="ofs-criteria-note">{props.note}</p>
      <ul className="ofs-criteria-rows">
        {list.map((criterion) => (
          <Row
            key={criterion.id}
            criterion={criterion}
            unmet={props.unmet?.includes(criterion.id) ?? false}
            draft={draft}
            onChange={onChange}
          />
        ))}
        {draft.added.map((text, at) => (
          <li key={text} className="ofs-criterion" data-state="added">
            <span className="ofs-criterion-id">new</span>
            <span className="ofs-criterion-text">{text}</span>
            <span className="ofs-criterion-acts">
              <Button
                look="ghost"
                size="small"
                aria-label={`Remove the new criterion ${at + 1}`}
                onClick={() =>
                  onChange({
                    ...draft,
                    added: draft.added.filter((_, one) => one !== at),
                  })
                }
              >
                Remove
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <Add
        onAdd={(text) =>
          // The same words twice would be one criterion: they are added once.
          draft.added.includes(text) ||
          onChange({ ...draft, added: [...draft.added, text] })
        }
      />
    </div>
  );
}
