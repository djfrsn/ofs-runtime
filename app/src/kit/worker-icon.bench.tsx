/** A worker's icon: the set, its sizes, and where the worker's name is. */
import { WORKER_ICONS } from "../../../src/app/worker-icons.ts";
import type { BenchSection } from "../workbench/bench.tsx";
import { ConfigRows } from "./worker-card.tsx";
import { WorkerIcon } from "./worker-icon.tsx";

const SIZES = [16, 32, 48, 64] as const;

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "worker-icon",
    title: "Worker icon",
    states: [
      {
        name: "The icons of the set, by name",
        draw: () => (
          <ConfigRows
            rows={WORKER_ICONS.map((icon) => ({
              label: icon,
              value: <WorkerIcon look={{ icon }} size={32} />,
            }))}
          />
        ),
      },
      {
        name: "The sizes, alone: the worker's name is what is heard",
        draw: () => (
          <ConfigRows
            rows={SIZES.map((size) => ({
              label: `${size} px`,
              value: (
                <WorkerIcon
                  look={{ icon: "lifecycle" }}
                  size={size}
                  alone="Lifecycle worker"
                />
              ),
            }))}
          />
        ),
      },
    ],
  },
];
