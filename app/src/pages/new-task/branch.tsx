/**
 * The branch of the task that is written: what a person chose, kept as a draft, and whether it is
 * still there. A start without a choice names no branch, so the runtime takes the usual one.
 */
import { useQuery } from "@tanstack/react-query";
import type { StartBody } from "../../data/acts.ts";
import { BranchPick, type PickedBranch } from "../../kit/branch-pick.tsx";
import { useKept } from "../../kit/draft.ts";
import { useServices } from "../../shell/services.ts";
import { draftOf } from "./drafts.ts";
import { branchesQuery, usualBranchQuery } from "./reads.ts";

/** In place of a branch's name: an agent chooses it (docs/delivery.md). */
const AUTO = "auto";

const nameOr = (kept: string) => (kept === "" ? undefined : kept);

/** For the form of `factory`, which has these repositories; undefined while nobody has said. */
export function useBranch(
  factory: string,
  repositories: readonly string[] | undefined,
) {
  const on = repositories !== undefined && repositories.length > 0;
  const { ask } = useServices();
  const [branch, setBranch] = useKept(draftOf(factory, "branch"));
  const [landsIn, setLandsIn] = useKept(draftOf(factory, "landsIn"));
  const usual = useQuery(usualBranchQuery(ask, factory)).data;
  const read = useQuery(branchesQuery(ask, factory, on));
  const { data } = read;
  // One that a remote did not answer for may be there all the same: the start asks again.
  const gone =
    data === undefined || data.unasked === true
      ? undefined
      : [branch, landsIn].find(
          (name) =>
            name !== "" && name !== AUTO && !data.branches.includes(name),
        );
  const picked: PickedBranch =
    branch === AUTO
      ? { by: "agent" }
      : { by: "person", branch: nameOr(branch), landsIn: nameOr(landsIn) };
  const body: Pick<StartBody, "branch" | "landsIn"> = {
    ...(branch !== "" && { branch }),
    ...(landsIn !== "" && { landsIn }),
  };
  return {
    /** A draft kept a choice, and whether the factory has a repository for it is not known yet. */
    unsure: repositories === undefined && (branch !== "" || landsIn !== ""),
    gone: on ? gone : undefined,
    body: on ? body : {},
    pick: on && (
      <BranchPick
        picked={picked}
        usual={usual}
        branches={data?.branches}
        failed={read.isError}
        gone={gone !== undefined}
        onOpen={() => void read.refetch({ cancelRefetch: false })}
        onPick={(next) => {
          setBranch(next.by === "agent" ? AUTO : (next.branch ?? ""));
          setLandsIn(next.by === "agent" ? "" : (next.landsIn ?? ""));
        }}
      />
    ),
  };
}
