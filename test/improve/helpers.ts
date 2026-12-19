/** Factories and fixture logs for the improve tests. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SignalEvent } from "../../src/improve/signals.js";
import type { JsonObject } from "../../src/model/types.js";

const FACTORY_YAML = `schemaVersion: "0.2.0"
name: improve-factory
repositories: []
workerDefaults:
  model: test-model
x-ofs:
  defaults:
    maxVisits: 4
  permissions:
    default: deny
    rules:
      - action: allow
        kinds: [execute]
        reason: commands
      - action: deny
        commands: ["\\\\bcurl\\\\b"]
        reason: no curl
  risk:
    default: medium
  proof:
    mutation: true
  improve:
    minSignals: 3
    minTasks: 2
blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt:
        file: stages/implement.md
      outputs: A summary of the change.
      x-ofs:
        maxVisits: 3
        checks:
          - name: change-file
            run: test -f change.txt
            timeoutSeconds: 60
      gates:
        ship:
          prompt: Ship the change?
          outputs: approve or reject
          x-ofs:
            answers: [approve, reject]
      to: review
    review:
      worker: reviewer
      prompt: Review the change.
      x-ofs:
        review: true
      to: report
    report:
      worker: foreman
      prompt: Report what was done.
      outputs: A one-line report.
      gates:
        risky:
          when: The change touches security.
          prompt: Approve the risky change?
          outputs: approve or reject
      to: end
`;

/** Writes a factory with checks, a gate with answers, a review stage, permissions, a scorer and a suite. */
export function writeImproveFactory(
  dir: string,
  options: { suite?: boolean; factoryYaml?: string } = {},
): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  write("factory.yaml", options.factoryYaml ?? FACTORY_YAML);
  write("stages/implement.md", "Make the change and write change.txt.\n");
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  write(
    "workers/reviewer/worker.md",
    "---\ndescription: Reviews changes.\nx-role: reviewer\n---\nYou review changes.\n",
  );
  write(
    "scorers/quality/scorer.md",
    "---\nname: Quality\nworkers: [implementer]\nlabels:\n  - {value: good, score: 1}\n  - {value: bad, score: 0}\npassingScore: 0.5\nx-improve: true\n---\nIs the change good?\n",
  );
  write("checks/extra.sh", "#!/bin/sh\nexit 0\n");
  if (options.suite !== false) {
    write(
      "benchmarks/core/suite.yaml",
      "name: Core\nworker: implementer\ntasks: [write-file]\n",
    );
    write(
      "benchmarks/core/tasks/write-file.yaml",
      "title: Write the file\nprompt: Write change.txt.\nsuccessCriteria: change.txt exists.\nx-ofs:\n  checks:\n    - name: file\n      run: test -f change.txt\n",
    );
  }
  return dir;
}

/** Replaces `from` with `to` in a file (exactly once). */
export function edit(dir: string, rel: string, from: string, to: string): void {
  const file = join(dir, rel);
  const text = readFileSync(file, "utf8");
  if (!text.includes(from))
    throw new Error(`${rel} does not contain ${JSON.stringify(from)}`);
  writeFileSync(file, text.replace(from, to));
}

let seq = 0;

/** A fixture event (the fields the signals read). */
export function ev(
  taskId: string,
  type: string,
  payload: JsonObject,
  extra: { stage?: string; worker?: string; time?: string; id?: string } = {},
): SignalEvent {
  seq += 1;
  const e: SignalEvent = {
    id: extra.id ?? `e-${String(seq).padStart(10, "0")}`,
    seq,
    time: extra.time ?? `2026-12-0${1 + (seq % 9)}T10:00:00.000Z`,
    taskId,
    type,
    payload,
  };
  if (extra.stage !== undefined) e.stage = extra.stage;
  if (extra.worker !== undefined) e.worker = extra.worker;
  return e;
}
