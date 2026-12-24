/**
 * The tasks of every factory on this machine as one list: the list of the Tasks page (`../tasks/`)
 * over all of them, with the factory of each. The Dashboard leads here. A factory whose state cannot
 * be read hides no other: it is named over the list, with the reason.
 */
import { useQuery } from "@tanstack/react-query";
import { overviewQuery } from "../../data/reads.ts";
import { ButtonLink } from "../../kit/button.tsx";
import { Stack } from "../../kit/layout.tsx";
import { PageActions } from "../../kit/list-bar.tsx";
import { pageAddress, readAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { Problems } from "../dashboard/problems.tsx";
import type { PageProps } from "../registry.ts";
import { TaskList } from "../tasks/tasks.tsx";

/** The line under the page's title. */
export const about = "Every task of every factory on this machine.";

/** What stands beside the page's title: the way back. */
export function Action() {
  const place = readAddress(useServices().addresses.current());
  if (place.kind !== "page") return null;
  return (
    <PageActions>
      <ButtonLink
        back
        text="Dashboard"
        to={{ kind: "inside", path: pageAddress(place.factory, "dashboard") }}
      />
    </PageActions>
  );
}

/** The factories whose tasks are not in the list, and why; nothing while there is none. */
function NotListed() {
  const { ask } = useServices();
  const { data } = useQuery(overviewQuery(ask));
  const problems = data?.problems ?? [];
  if (problems.length === 0) return null;
  return <Problems problems={problems} titleOf={({ name }) => name} />;
}

export function Page({ factory }: PageProps) {
  return (
    <Stack gap="large">
      <NotListed />
      <TaskList factory={factory} every />
    </Stack>
  );
}
