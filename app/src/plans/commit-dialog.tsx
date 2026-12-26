/**
 * What a commit would do, before it is done: the lane, its end or its front, and where the tasks
 * would sit, as the runtime answers it. What is said under it stops nothing.
 */
import { type ReactNode, useState } from "react";
import { Button } from "../kit/button.tsx";
import { numberText } from "../kit/format.ts";
import { Dialog, DialogClose } from "../kit/overlay.tsx";
import { goInside, useServices } from "../shell/services.ts";
import {
  byKeyOf,
  changesIn,
  countOf,
  seatsOf,
  type TasksByKey,
  tasksIn,
} from "./draft-model.ts";
import { Mark } from "./plan-parts.tsx";
import { countText, type QueueActs } from "./queue-acts.ts";
import {
  type DraftData,
  draftsAddress,
  type PreviewData,
  type QueueData,
  usePreview,
} from "./queue-reads.ts";
import { newInQueue } from "./reads.ts";
import "./drafts.css";

interface Option {
  readonly value: string;
  readonly label: string;
  readonly detail?: string;
}

function Pick(props: {
  readonly legend: string;
  readonly options: readonly Option[];
  readonly value: string | undefined;
  readonly beside?: boolean;
  readonly onChange: (value: string) => void;
}) {
  const { legend, options, value, beside = false, onChange } = props;
  return (
    <fieldset className="ofs-commit-pick" data-beside={beside}>
      <legend>{legend}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={`commit ${legend}`}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>
              <b>{option.label}</b>
              {option.detail !== undefined && <span>{option.detail}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Seats(props: {
  readonly preview: PreviewData;
  readonly draft: DraftData;
  readonly byKey: TasksByKey;
}) {
  const { preview, draft, byKey } = props;
  const words = (key: string) => byKey.get(key)?.title ?? key;
  return (
    <ol className="ofs-commit-seats" aria-label="Where they will sit">
      {seatsOf(preview, draft.tasks).map((seat, at) => {
        const id = `${at} ${seat.kind}`;
        if (seat.kind === "more")
          return (
            <li key={id} data-seat="more">
              {numberText(seat.count)} more
            </li>
          );
        if (seat.kind === "draft")
          return (
            <li key={id} data-seat="draft">
              {draft.name} <span>{numberText(seat.count)}</span>
            </li>
          );
        return (
          <li key={id} data-seat={seat.kind}>
            <span>{words(seat.key)}</span>
            {seat.kind === "along" && <span>Comes along</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Notices(props: { readonly draft: DraftData; readonly bare: number }) {
  const { draft, bare } = props;
  const changes = changesIn(draft);
  const lines: ReactNode[] = [
    draft.editing && (
      <p key="editing">
        <Mark of="running" />
        Agent editing. Commits what is written so far
      </p>
    ),
    changes > 0 && (
      <p key="changes" data-warns>
        {countText(changes, "change")} not seen yet
      </p>
    ),
    bare > 0 && (
      <p key="bare" data-warns>
        {bare === 1
          ? "1 needs details before it can start"
          : `${numberText(bare)} need details before they can start`}
      </p>
    ),
  ];
  return <div className="ofs-commit-notices">{lines}</div>;
}

function Body(props: {
  readonly factory: string;
  readonly queue: QueueData;
  readonly draft: DraftData;
  readonly acts: QueueActs;
  readonly onClose: () => void;
}) {
  const { factory, queue, draft, acts, onClose } = props;
  const { addresses } = useServices();
  const byKey = byKeyOf(queue);
  const { lanes } = queue;
  const [chosen, choose] = useState(lanes[0]?.name);
  // A lane may be renamed or deleted while this is open.
  const lane =
    lanes.find(({ name }) => name === chosen)?.name ?? lanes[0]?.name;
  const [front, setFront] = useState(false);
  const [busy, setBusy] = useState(false);
  // Not asked again while it is committed: then there is no such draft.
  const preview = usePreview(
    factory,
    { draft: draft.id, lane, front },
    { on: !busy },
  );
  const { data, isPlaceholderData, isError } = preview;
  const waiting = (keys: readonly string[]) =>
    keys.filter((key) => byKey.get(key)?.state === "queued").length;
  const own = tasksIn(byKey, draft.tasks);
  const bare = own.filter(
    ({ needsDetails, removed }) => needsDetails && removed !== true,
  ).length;
  const commit = async () => {
    if (data === undefined || isPlaceholderData) return;
    setBusy(true);
    const done = await acts.act({
      act: "commit",
      draft: draft.id,
      front,
      ...(lane !== undefined && { lane }),
      // The order that was shown rests on this version, and so does the commit.
      from: data.version,
    });
    if (done === undefined) return setBusy(false);
    onClose();
    const { tasks } = countOf(own);
    acts.say(done, {
      title: `Committed ${countText(tasks, "task")}`,
      word: draft.name,
      // Offered until a person closes it: the server refuses it once a task has started.
      timeout: 0,
      undone: () => goInside(draftsAddress(factory, draft.id), addresses),
    });
    const keys = own.flatMap(({ key, removed }) => (removed ? [] : [key]));
    goInside(newInQueue(factory, keys), addresses);
  };
  return (
    <div className="ofs-commit">
      {lanes.length > 0 && (
        <Pick
          legend="Lane"
          value={lane}
          onChange={choose}
          options={lanes.map(({ name, paused, tasks }) => ({
            value: name,
            label: name,
            detail: `${paused ? "Paused · " : ""}${numberText(waiting(tasks))} waiting`,
          }))}
        />
      )}
      <Pick
        legend="Place"
        beside
        value={front ? "front" : "end"}
        onChange={(value) => setFront(value === "front")}
        options={[
          { value: "end", label: "End" },
          { value: "front", label: "Front" },
        ]}
      />
      {isError ? (
        <p role="alert" className="ofs-drafts-warn">
          Where they would sit cannot be read.
        </p>
      ) : (
        data !== undefined && (
          <Seats preview={data} draft={draft} byKey={byKey} />
        )
      )}
      <Notices draft={draft} bare={bare} />
      <div className="ofs-commit-acts">
        <Button
          look="primary"
          loading={busy}
          loadingLabel="Committing"
          aria-disabled={data === undefined || isPlaceholderData}
          onClick={() => void commit()}
        >
          Commit
        </Button>
        <DialogClose>
          <Button>Cancel</Button>
        </DialogClose>
      </div>
    </div>
  );
}

export function CommitDialog(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly factory: string;
  readonly queue: QueueData;
  readonly draft: DraftData;
  readonly acts: QueueActs;
}) {
  const { open, onClose, queue, draft } = props;
  const { tasks } = countOf(tasksIn(byKeyOf(queue), draft.tasks));
  return (
    <Dialog
      title={`Commit ${countText(tasks, "task")}`}
      shown={{
        open,
        onChange: (next) => {
          if (!next) onClose();
        },
      }}
    >
      <Body {...props} />
    </Dialog>
  );
}
