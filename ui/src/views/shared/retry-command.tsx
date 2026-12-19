/**
 * The exact command that makes a failed task runnable again, with the note that only a person
 * runs it. Used by the overview and, later, the task page.
 */
import { CommandBox } from "../../kit/command.tsx";
import { Note } from "../../kit/text.tsx";

export function RetryCommand(props: { readonly taskId: string }) {
  const command = `ofs retry ${props.taskId}`;
  return (
    <div data-slot="retry" className="mt-xs mb-3xs max-w-140">
      <CommandBox
        command={command}
        label={`${command} (continue the failed task)`}
      />
      <Note icon="person">
        Only a person retries a task, in their own terminal. This page cannot
        retry it.
      </Note>
    </div>
  );
}
