/**
 * Says that something is wrong with what a completed task landed: a check of the merged change with
 * one finding, as `ofs qa <task> returned --found "…"` records it. It starts nothing: a fix is asked
 * for with that command's `--fix`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { QA_PATH, QaActed, type QaBody } from "../../../../src/app/act-qa.ts";
import {
  ActRefused,
  mayStart,
  sendAct,
  sessionQuery,
} from "../../data/acts.ts";
import { Button } from "../../kit/button.tsx";
import { clearDraft } from "../../kit/draft.ts";
import { TextArea } from "../../kit/field.tsx";
import { ActRefused as Refused, OffButton } from "../../kit/gate-card.tsx";
import { Dialog } from "../../kit/overlay.tsx";
import { Select } from "../../kit/select.tsx";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";
import { bugCommand } from "./commands.ts";
import { bugDraft } from "./drafts.ts";
import type { TaskData } from "./reads.ts";
import { CommandButton, IN_TERMINAL } from "./state.tsx";

const TEXT = "Report a bug";
const CANNOT = "This control room's server cannot record a bug.";

/** The severities and the kinds the runtime takes (`src/review/judge.ts`), in its order. */
export const SEVERITIES = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];
export const CATEGORIES = [
  { value: "criterion", label: "Criterion not met" },
  { value: "wrong-behaviour", label: "Wrong behaviour" },
  { value: "regression", label: "Regression" },
  { value: "security", label: "Security" },
  { value: "data-loss", label: "Data loss" },
  { value: "harm", label: "Harm" },
  { value: "false-statement", label: "False statement" },
  { value: "tests", label: "Tests" },
  { value: "looks", label: "Looks" },
  { value: "speed", label: "Speed" },
  { value: "upkeep", label: "Upkeep" },
];

interface Bug {
  readonly what: string;
  readonly severity: string;
  readonly category: string;
}

const NEW: Bug = { what: "", severity: "medium", category: "wrong-behaviour" };

function useReport(task: TaskData, onSent: () => void) {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ what, ...sorted }: Bug) =>
      sendAct(
        { ask, send, client },
        {
          path: QA_PATH,
          body: {
            task: task.id,
            result: "returned",
            findings: [{ what: what.trim(), ...sorted }],
          } satisfies QaBody,
          said: QaActed,
        },
      ),
    onSuccess: () => {
      clearDraft(bugDraft(task));
      toast({
        state: "ok",
        word: "Recorded",
        title: "Bug recorded",
        id: `bug-${task.id}`,
      });
      onSent();
      return client.invalidateQueries({ queryKey: ["task", task.id] });
    },
  });
}

function BugDialog({ task }: { readonly task: TaskData }) {
  const [open, setOpen] = useState(false);
  const [bug, setBug] = useState(NEW);
  const report = useReport(task, () => {
    setOpen(false);
    setBug(NEW);
  });
  const { error, isPending } = report;
  return (
    <>
      <Button onClick={() => setOpen(true)}>{TEXT}</Button>
      <Dialog
        shown={{
          open,
          onChange: (shown) => {
            // What the server said was of the words sent then.
            if (!shown) report.reset();
            setOpen(shown);
          },
        }}
        title={TEXT}
        actions={
          bug.what.trim() === "" ? (
            <OffButton
              look="primary"
              text={TEXT}
              why="Write what is wrong first"
            />
          ) : (
            <Button
              look="primary"
              loading={isPending}
              loadingLabel="Sending"
              aria-disabled={isPending || undefined}
              onClick={isPending ? undefined : () => report.mutate(bug)}
            >
              {TEXT}
            </Button>
          )
        }
      >
        <TextArea
          label="What is wrong"
          rows={4}
          maxLength={100_000}
          keep={bugDraft(task)}
          value={bug.what}
          onChange={({ target }) => setBug({ ...bug, what: target.value })}
        />
        <Select
          label="Severity"
          options={SEVERITIES}
          value={bug.severity}
          onChange={(severity) => setBug({ ...bug, severity })}
        />
        <Select
          label="Kind"
          options={CATEGORIES}
          value={bug.category}
          onChange={(category) => setBug({ ...bug, category })}
        />
        {error !== null && (
          <Refused
            label="The bug was not recorded"
            title="The bug was not recorded"
            reason={
              error instanceof ActRefused
                ? error.message
                : "It could not be sent."
            }
            command={error instanceof ActRefused ? error.command : undefined}
          />
        )}
      </Dialog>
    </>
  );
}

/** In the head of a completed task; a session that may not record one has the command to copy. */
export function ReportBug({ task }: { readonly task: TaskData }) {
  const { ask } = useServices();
  const session = useQuery(sessionQuery(ask));
  if (task.status !== "completed") return null;
  const may = mayStart(session.data, CANNOT);
  if (may === undefined) return <Button aria-disabled>{TEXT}</Button>;
  if (may === true) return <BugDialog task={task} />;
  return (
    <CommandButton
      text={TEXT}
      title={TEXT}
      about={`${may.replace(/\.$/, "")}. ${IN_TERMINAL}`}
      command={bugCommand(task.id, NEW)}
    />
  );
}
