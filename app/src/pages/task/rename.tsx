/**
 * The head of a task's page, whose name is changed in its place (`ofs rename`). A session that may
 * not start tasks has the command to copy behind the pencil, with the server's reason.
 */
import type { ComponentProps } from "react";
import { Command } from "../../kit/command.tsx";
import { RecordHead } from "../../kit/record.tsx";
import type { Rename } from "../../kit/record-name.tsx";
import { Text } from "../../kit/text.tsx";
import { useTaskAct } from "./act.tsx";
import { renameCommand } from "./commands.ts";
import type { TaskData } from "./reads.ts";
import { IN_TERMINAL } from "./state.tsx";
import { knownAs, nameOf } from "./words.ts";

const LABEL = "Rename the task";

export function TaskHead(
  props: Omit<
    ComponentProps<typeof RecordHead>,
    "title" | "known" | "rename"
  > & { readonly task: TaskData },
) {
  const { task, ...head } = props;
  const acting = useTaskAct(task, "here");
  const may = acting.may("rename");
  const rename: Rename =
    may === undefined
      ? { label: LABEL, may }
      : may !== true
        ? {
            label: LABEL,
            may: false,
            instead: (
              <>
                <Text text={`${may.replace(/\.$/, "")}. ${IN_TERMINAL}`} />
                <Command command={renameCommand(task.id)} />
              </>
            ),
          }
        : {
            label: LABEL,
            may,
            value: task.name ?? "",
            without: nameOf({ ...task, name: "" }),
            sending: acting.sending === "rename",
            refused: acting.refused?.message,
            save: (name, saved) => acting.give({ act: "rename", name }, saved),
          };
  return (
    <RecordHead
      {...head}
      title={nameOf(task)}
      known={knownAs(task)}
      rename={rename}
    />
  );
}
