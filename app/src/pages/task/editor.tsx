/**
 * A file the task's records name, as the way to it: in the person's editor, on its forge, or why
 * neither (`GET /api/task/<id>/editor`, `src/ui/server/api/editor.ts`). The server opens the file:
 * the page has only its name, and never learns where it is.
 */
import {
  keepPreviousData,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { FileName, type FileWay } from "../../kit/file-name.tsx";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";
import { readOr, text, under } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";

const Files = z.object({
  files: z.array(z.object({ file: z.string(), why: text, forge: text })),
});

type FileData = z.infer<typeof Files>["files"][number];

/** Null from a server that opens no file. `listed`: files the server knows only since it read them. */
const editorQuery = (ask: Ask, factory: string, task: string, listed: string) =>
  queryOptions({
    queryKey: ["task", task, "editor", listed],
    queryFn: async () => {
      const answer = await readOr(ask, under(task, "editor"), Files);
      return answer && new Map(answer.files.map((one) => [one.file, one]));
    },
    placeholderData: keepPreviousData,
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

const Refusal = z.object({ error: z.string() });

/** Asks the server to open the file, and says why it did not. */
async function openFile(
  ask: Ask,
  address: string,
): Promise<string | undefined> {
  try {
    const reply = await ask(address);
    if (reply.ok) return undefined;
    const said = Refusal.safeParse(await reply.json().catch(() => null));
    return said.data?.error ?? `The server answered ${reply.status}.`;
  } catch {
    return "The control room's server does not answer.";
  }
}

const UNRECORDED = "The task's records do not name this file.";

function useWay(
  task: TaskData,
  file: string,
  line: number | undefined,
  listed: string,
): FileWay | undefined {
  const { ask } = useServices();
  const toast = useToast();
  const { data } = useQuery(editorQuery(ask, task.factory.id, task.id, listed));
  if (data == null || file === "") return undefined;
  const found: FileData = data.get(file) ?? { file, why: UNRECORDED };
  const { why, forge } = found;
  if (why !== undefined)
    return {
      kind: "none",
      why,
      forge:
        forge === undefined || line === undefined ? forge : `${forge}R${line}`,
    };
  const asked = new URLSearchParams({
    file,
    ...(line !== undefined && { line: String(line) }),
  });
  const address = under(task.id, `editor/open?${asked}`);
  return {
    kind: "editor",
    address,
    onOpen: () =>
      void openFile(ask, address).then((problem) => {
        if (problem !== undefined)
          toast({
            state: "fail",
            word: "Not opened",
            title: file,
            description: problem,
            id: "open-file",
          });
      }),
  };
}

/** The name of a file of the task, with its line where one is given. */
export function TaskFile(props: {
  readonly task: TaskData;
  readonly file: string;
  readonly line?: number;
  /** The files of the forge's list, where the name is from there. */
  readonly listed?: string;
  /** Says in words that it opens in the editor, where it stands alone. */
  readonly says?: boolean;
  /** Without its folders, which its title then has. */
  readonly short?: boolean;
  /** With its folders quieter than the file. */
  readonly parted?: boolean;
}) {
  const { task, file, line, listed = "" } = props;
  // A finding about a whole file has the line 0.
  const at = line === 0 ? undefined : line;
  const way = useWay(task, file, at, listed);
  const name = line === undefined ? file : `${file}:${line}`;
  return (
    <FileName
      text={name}
      short={props.short ? name.slice(name.lastIndexOf("/") + 1) : undefined}
      parted={props.parted}
      way={way}
      says={props.says}
    />
  );
}
