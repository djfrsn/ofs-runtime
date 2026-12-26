/** The blueprint of the made-up factory whose tasks show a visit in depth. Every name is made up. */
import type { MapData } from "./reads.ts";

const stage = (name: string, description: string) => ({
  name,
  description,
  worker: name === "research" ? "researcher" : "lifecycle-worker",
  model: "opus",
  kind: "leaf" as const,
  maxVisits: 4,
  maxAttempts: 2,
  gates: [],
});

export const MAP = {
  blueprint: {
    scopes: [
      {
        name: "root",
        stages: [
          "research",
          "triage",
          "spec",
          "implement",
          "security-check",
          "review",
        ],
        start: [{ to: "research" }],
      },
    ],
    stages: [
      stage("research", "Reads the code the request is about"),
      stage("triage", "Says how large the work is"),
      stage("spec", "Writes what will be built"),
      stage("implement", "Changes the code as the spec says"),
      stage("security-check", "Looks for what must not ship"),
      stage("review", "Reads the change against the spec"),
    ],
  },
} satisfies MapData;
