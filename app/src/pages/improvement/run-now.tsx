/**
 * Run now: what a person chooses before a proposal is started, and the command that starts it as
 * chosen. The page starts nothing itself.
 */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Checkbox, OptionCards } from "../../kit/choice.tsx";
import { Command } from "../../kit/command.tsx";
import { TextField } from "../../kit/field.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import type { ImprovementData } from "./reads.ts";
import { evidenceText, startCommand } from "./words.ts";

/** A task is named by its id or by a ticket key, neither of which has a space in it. */
const TASK = /^[\w.:-]*$/;

function Choosing({ data }: { readonly data: ImprovementData }) {
  const candidates = data.patterns.filter(
    ({ proposeCommand }) => proposeCommand !== undefined,
  );
  const [chosen, setChosen] = useState(candidates[0]?.id);
  const [task, setTask] = useState("");
  const [unvalidated, setUnvalidated] = useState(false);
  const named = task.trim();
  const ready = TASK.test(named) && (named !== "" || chosen !== undefined);
  return (
    <Stack>
      {candidates.length > 0 ? (
        <OptionCards
          legend="Patterns"
          value={named === "" ? (chosen ?? null) : null}
          onChange={setChosen}
          options={candidates.map((pattern) => ({
            value: pattern.id,
            label: pattern.label,
            detail: evidenceText(pattern.signals, pattern.tasks),
            disabled: named !== "",
          }))}
        />
      ) : (
        <Text text="No pattern is a candidate without a proposal. Name a task below to propose from its signals alone." />
      )}
      <Checkbox
        label="Count failing scores of scorers that are not validated"
        checked={unvalidated}
        onChange={(event) => setUnvalidated(event.currentTarget.checked)}
      />
      <TextField
        label="Only this task (optional)"
        placeholder="A task id or a ticket key"
        value={task}
        onChange={(event) => setTask(event.currentTarget.value)}
        hint="With a task, each of its patterns is a candidate without the thresholds."
        error={
          TASK.test(named)
            ? undefined
            : "A task id or a ticket key has no space in it."
        }
      />
      {ready && (
        <Stack gap="small">
          <Text
            look="note"
            text="Only a person starts it, and it spends allowance. In your terminal:"
          />
          <Command
            command={startCommand({
              factory: data.factory.name,
              pattern: chosen,
              task: named,
              unvalidated,
            })}
          />
        </Stack>
      )}
    </Stack>
  );
}

const WORDS = (
  <>
    <Icon name="improvement" />
    Run now
  </>
);

/** Beside the page's title. Until the server has answered there is nothing to choose from. */
export function RunNow({
  data,
}: {
  readonly data: ImprovementData | undefined;
}) {
  if (data === undefined || data.unreadable !== undefined)
    return <Button aria-disabled>{WORDS}</Button>;
  return (
    <Dialog
      title="Start a proposal"
      description="One agent session reads the signals of one pattern and proposes a change to the factory's files, for you to answer."
      trigger={<Button look="primary">{WORDS}</Button>}
      actions={
        <>
          <DialogClose>
            <Button>Cancel</Button>
          </DialogClose>
          <Tooltip text="Not built yet">
            <Button aria-disabled>
              Start the proposal
              <span className="kit-spoken">: from this page</span>
            </Button>
          </Tooltip>
        </>
      }
    >
      <Choosing data={data} />
    </Dialog>
  );
}
