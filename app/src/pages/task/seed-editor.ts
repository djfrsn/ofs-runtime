/** Made-up answers about the files of a task that open in an editor. Every name is made up. */
import type { EditorFileView } from "../../../../src/ui/server/api/editor-types.ts";
import type { PageState } from "../bench.ts";
import { taskPath } from "./seed.ts";

export const REMOVED = "The task's workspace was removed.";

/** The state with what the server says of its files. It takes every request to open one, and opens nothing. */
export function withEditor(
  state: PageState,
  task: string,
  files: readonly (EditorFileView & { readonly line?: number })[],
): PageState {
  const at = `${taskPath(task)}/editor`;
  const asked = ({ file, line }: (typeof files)[number]) =>
    `${at}/open?${new URLSearchParams({ file, ...(line !== undefined && { line: String(line) }) })}`;
  return {
    ...state,
    answers: new Map<string, object>([
      ...(state.answers ?? []),
      [at, { files }],
      ...files
        .filter(({ why }) => why === undefined)
        .map((one) => [asked(one), {}] as const),
    ]),
  };
}
