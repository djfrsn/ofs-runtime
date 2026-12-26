/**
 * Every page says of a running task whether a runner has it, and no event of a task tells that one
 * stopped or started: when it did, all that is shown is read again.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

/** A runner that was killed holds its tasks for this long after (`DEFAULT_LEASE_TTL_MS`), and a little. */
const HOLDS_MS = 65_000;

/** Reads all that is shown again when the runner starts or stops, by what the frame last read. */
export function useRunnerNews(
  read: { readonly machine: { readonly runtimeAlive: boolean } } | undefined,
): void {
  const alive = read?.machine.runtimeAlive;
  const client = useQueryClient();
  const last = useRef(alive);
  useEffect(() => {
    const before = last.current;
    last.current = alive;
    if (before === undefined || alive === undefined || before === alive) return;
    const reread = () => void client.invalidateQueries();
    reread();
    if (alive) return;
    const later = setTimeout(reread, HOLDS_MS);
    return () => clearTimeout(later);
  }, [alive, client]);
}
