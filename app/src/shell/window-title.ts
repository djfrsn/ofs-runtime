/** The window's title: how many gates wait, then where the reader is. */
import { useEffect } from "react";
import type { OverviewData } from "../data/reads.ts";
import { written } from "./navigation.ts";

/** The open gates of every factory together: the sum of what the sidebar says at their heads. */
const waitingInAll = (data: OverviewData | undefined): number =>
  data?.factories.reduce((sum, { openGates }) => sum + openGates, 0) ?? 0;

/** How many gates wait, in any factory, stands first: a window in the background says it too. */
export function useWindowTitle(
  data: OverviewData | undefined,
  page: string,
  factory?: string,
): void {
  const waiting = waitingInAll(data);
  useEffect(() => {
    const names = [page, factory, "ofs control room"];
    const name = names.filter((one) => one !== undefined).join(" · ");
    document.title = waiting > 0 ? `(${written(waiting)}) ${name}` : name;
  }, [waiting, page, factory]);
}
