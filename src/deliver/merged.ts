/**
 * Whether a pull request the log knows has been merged, asked of the forge with one `gh pr view`
 * that changes nothing. The pull request is named by its address, so it is asked from any folder.
 */
import { z } from "zod";
import type { MergedAs } from "../exec/intervention-noticed.js";
import { tail } from "./programs.js";
import type { RunTool } from "./target.js";

const PullView = z.looseObject({
  state: z.string(),
  mergeCommit: z.looseObject({ oid: z.string() }).nullish(),
  mergedBy: z.looseObject({ login: z.string() }).nullish(),
});

/** What the forge says of the pull request: how it merged, that it is not merged, or neither. */
export type MergedAnswer =
  | { merged: MergedAs | undefined }
  | { unknown: string };

export async function askMerged(
  url: string,
  gh: string,
  cwd: string,
  run: RunTool,
): Promise<MergedAnswer> {
  const fields = "state,mergeCommit,mergedBy";
  const result = await run(gh, ["pr", "view", url, "--json", fields], cwd);
  if (result.code !== 0)
    return { unknown: tail(`${result.stdout}\n${result.stderr}`) };
  try {
    const pull = PullView.parse(JSON.parse(result.stdout));
    if (pull.state !== "MERGED") return { merged: undefined };
    const merged: MergedAs = {};
    if (pull.mergeCommit) merged.commit = pull.mergeCommit.oid;
    if (pull.mergedBy) merged.mergedBy = pull.mergedBy.login;
    return { merged };
  } catch {
    return { unknown: "gh did not answer with the state of the pull request" };
  }
}
