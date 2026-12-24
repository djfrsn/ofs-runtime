/**
 * What this server says of one task (`GET /api/task/<id>`): the answer of the route
 * (`src/ui/server/api/task.ts`), with the places of the task's workspace and worktrees named from
 * the runtime's home and not by their paths on this machine (docs/ui.md, "Security model"). The
 * page may be read from another machine.
 */
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { z } from "zod";
import { inside } from "../../ui/server/api/improve.js";

/** The address of one task, and of nothing under it. */
export const TASK_ADDRESS = /^\/api\/task\/[^/]+$/;

/**
 * The answer about a task, read from the one of the route for the runtime's home at `home`:
 *
 * - `task.workspace` is `folder`, its path from the runtime's home with `/` between the parts
 *   (`factories/<factory>/workspaces/<task>`), and `present`, whether the folder exists.
 * - `task.repositories[].folder`, a worktree's path from the runtime's home, is in place of `path`.
 *
 * Every other field is passed on as it is.
 */
export function taskAnswer(home: string) {
  const named = (path: string) => inside(home, path) ?? basename(path);
  return z.looseObject({
    task: z.looseObject({
      workspace: z.string().transform((path) => ({
        folder: named(path),
        present: existsSync(path),
      })),
      repositories: z.array(
        z
          .looseObject({ path: z.string() })
          .transform(({ path, ...rest }) => ({ ...rest, folder: named(path) })),
      ),
    }),
  });
}
