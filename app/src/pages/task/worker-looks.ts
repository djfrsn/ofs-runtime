/** The icon of each worker of the task's factory, as the server chose it (`kit/worker-icon.tsx`). */
import { useQuery } from "@tanstack/react-query";
import type { WorkerLook } from "../../kit/worker-icon.tsx";
import { useServices } from "../../shell/services.ts";
import { lookOfWorker } from "../workers/words.ts";
import { mapWorkersQuery } from "./reads.ts";

/** How a worker is drawn, by its id; one the factory's files do not name now is the robot. */
export function useWorkerLooks(factory: string): (id: string) => WorkerLook {
  const { ask } = useServices();
  // The page has read the factory already: this asks for nothing.
  const { data } = useQuery(mapWorkersQuery(ask, factory));
  return (id) =>
    lookOfWorker(factory, data?.find((worker) => worker.id === id) ?? { id });
}
