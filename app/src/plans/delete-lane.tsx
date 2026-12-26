/** The question before a lane is deleted: what goes where, as the runtime answers it. */
import { useState } from "react";
import { Button } from "../kit/button.tsx";
import { Icon } from "../kit/icon.tsx";
import { Dialog, DialogClose } from "../kit/overlay.tsx";
import type { Column } from "./board-model.ts";
import { countText } from "./queue-acts.ts";
import { useDeleted } from "./queue-reads.ts";

const Goes = (props: { readonly what: string; readonly to: string }) => (
  <li>
    <b>{props.what}</b>
    <Icon name="on" size="small" />
    <span>{props.to}</span>
  </li>
);

function Body(props: {
  readonly factory: string;
  readonly lane: string;
  readonly column: Column;
  readonly onDelete: () => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const { factory, lane, column, onDelete, onClose } = props;
  const [busy, work] = useState(false);
  const { data, isError } = useDeleted(factory, lane, busy);
  const own = column.order.length;
  const others = (data?.moved ?? []).filter(
    (key) => !column.order.includes(key),
  ).length;
  const { now } = column;
  const runs = now.every(({ state }) => state === "started");
  const erase = async () => {
    if (data === undefined || busy) return;
    work(true);
    if (await onDelete()) onClose();
    else work(false);
  };
  return (
    <div className="ofs-commit">
      {isError ? (
        <p role="alert" className="ofs-drafts-warn">
          Where its tasks would go cannot be read.
        </p>
      ) : (
        data !== undefined && (
          <ul className="ofs-queue-goes">
            {own > 0 && (
              <Goes what={countText(own, "waiting task")} to="Backlog" />
            )}
            {others > 0 && (
              <Goes
                what={`${countText(others, "task")} that ${others === 1 ? "needs" : "need"} them`}
                to="Backlog"
              />
            )}
            {now.length > 0 && (
              <Goes
                what={`${now.length} ${runs ? "running" : "started"}`}
                to={data.beside ?? "Queue"}
              />
            )}
          </ul>
        )
      )}
      <div className="ofs-commit-acts">
        <Button
          look="primary"
          loading={busy}
          loadingLabel="Deleting"
          aria-disabled={data === undefined}
          onClick={() => void erase()}
        >
          Delete lane
        </Button>
        <DialogClose>
          <Button>Cancel</Button>
        </DialogClose>
      </div>
    </div>
  );
}

export function DeleteLane(props: {
  readonly factory: string;
  /** The lane that is asked about; what was asked last stays drawn while the window fades. */
  readonly column: Column | undefined;
  readonly open: boolean;
  /** Deletes it; false when that was refused. */
  readonly onDelete: (column: Column) => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const { factory, column, open, onDelete, onClose } = props;
  const lane = column?.lane;
  if (column === undefined || lane === undefined) return null;
  return (
    <Dialog
      title={`Delete ${lane}?`}
      shown={{
        open,
        onChange: (next) => {
          if (!next) onClose();
        },
      }}
    >
      <Body
        factory={factory}
        lane={lane}
        column={column}
        onDelete={() => onDelete(column)}
        onClose={onClose}
      />
    </Dialog>
  );
}
