/**
 * The files of the factory changed after an unfinished task started: which ones, each opening to
 * its lines (`GET /api/task/<id>/factory-change`), and what a person can do. The runtime keeps the
 * task on the files it started with until somebody moves it, so to keep them takes no button.
 */
import {
  keepPreviousData,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import { useRef, useState } from "react";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { ChangeRows, FileRow } from "../../kit/commits.tsx";
import { FileLines, FileSaid } from "../../kit/file-change.tsx";
import { GateActions, HoldCard, HoldText } from "../../kit/gate-card.tsx";
import { StageCard } from "../../kit/stage-list.tsx";
import { useServices } from "../../shell/services.ts";
import {
  ActButton,
  CancelButton,
  hasEnded,
  TaskActRefused,
  useTaskAct,
} from "./act.tsx";
import { acceptCommand } from "./commands.ts";
import { readOr, under } from "./depth-reads.ts";
import { lineDiff } from "./line-diff.ts";
import type { TaskData } from "./reads.ts";
import { short } from "./state.tsx";

const Changed = z.object({
  path: z.string(),
  kind: z.enum(["added", "removed", "changed"]),
  before: z.string().nullable().optional(),
  after: z.string().nullable().optional(),
});
type ChangedData = z.infer<typeof Changed>;
const Answer = z.object({ files: z.array(Changed) });

export const factoryChangePath = (id: string) => under(id, "factory-change");

/** Read again when the task moves, and when the present files are others. */
export const factoryChangeQuery = (ask: Ask, id: string, task?: TaskData) =>
  queryOptions({
    queryKey: [
      "task",
      id,
      "factory-change",
      task?.factoryDigest,
      task?.factoryNow,
    ],
    queryFn: () => readOr(ask, factoryChangePath(id), Answer),
    enabled: task !== undefined && isOnOlderFiles(task),
    retry: false,
  });

/** What is said of a file that has no lines to show. */
const saidOf = ({ before, after }: ChangedData) =>
  before === undefined || after === undefined
    ? "Its text is not shown"
    : (before ?? "") === (after ?? "")
      ? "It is empty"
      : "Only a line break differs";

function ChangedFile({ file }: { readonly file: ChangedData }) {
  const { path, kind, before, after } = file;
  const [open, setOpen] = useState(false);
  const turn = useRef<HTMLButtonElement>(null);
  const diff =
    before === undefined || after === undefined
      ? undefined
      : lineDiff(before, after ?? "");
  return (
    <FileRow
      path={path}
      kind={kind}
      lines={diff}
      open={open}
      onTurn={() => setOpen(!open)}
      turn={turn}
    >
      {diff === undefined || diff.hunks.length === 0 ? (
        <FileSaid>{saidOf(file)}</FileSaid>
      ) : (
        <FileLines
          path={path}
          hunks={diff.hunks}
          onClose={() => {
            setOpen(false);
            turn.current?.focus();
          }}
        />
      )}
    </FileRow>
  );
}

function Card(props: { readonly task: TaskData; readonly present: string }) {
  const { task, present } = props;
  const { ask } = useServices();
  const { data } = useQuery({
    ...factoryChangeQuery(ask, task.id, task),
    // The rows stay while other files are read, so that one a person opened stays open.
    placeholderData: keepPreviousData,
  });
  const acting = useTaskAct(task);
  const files = data?.files ?? [];
  return (
    <HoldCard title="The factory changed after this task started">
      <HoldText>
        {task.factoryDigest !== undefined && (
          <>
            Runs on <code>{short(task.factoryDigest)}</code> ·{" "}
          </>
        )}
        the factory has <code>{short(present)}</code>
      </HoldText>
      {files.length > 0 && (
        <ChangeRows>
          {files.map((file) => (
            <ChangedFile key={file.path} file={file} />
          ))}
        </ChangeRows>
      )}
      <GateActions>
        <CancelButton task={task} acting={acting} />
        <ActButton
          acting={acting}
          act={{ act: "accept" }}
          look="primary"
          text="Continue on the new definition"
          title="Continue on the new definition"
          command={acceptCommand(task.id)}
        />
      </GateActions>
      <TaskActRefused acting={acting} />
    </HoldCard>
  );
}

/** Whether the task goes on, on files of its factory that are not the present ones. */
export const isOnOlderFiles = (task: TaskData) =>
  task.factoryNow !== undefined && !hasEnded(task);

export const FactoryChanged = ({ task }: { readonly task: TaskData }) =>
  task.factoryNow === undefined || !isOnOlderFiles(task) ? null : (
    <StageCard key={task.id}>
      <Card task={task} present={task.factoryNow} />
    </StageCard>
  );
