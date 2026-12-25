/**
 * A home with one task that changed files and had a review with findings, its workspace on disk, and
 * a server over it that writes down what it would open. No test opens an editor.
 */
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AppServerOptions } from "../../src/app/server/server.js";
import type { NewEvent } from "../../src/exec/events.js";
import type { GhReply } from "../helpers/fake-gh.js";
import { FIRST, usePullHome } from "./pull-home.js";

const REPO = "example-org/storefront";

/** The first visit of a stage, which a review is part of. */
const STARTED: NewEvent = {
  type: "stage.started",
  payload: {
    visit: 1,
    kind: "leaf",
    mode: "inline",
    headCommit: null,
    baseCommit: null,
  },
};

/** The worktrees of the task, by their folders. */
export const prepared = (...dirs: string[]): NewEvent => ({
  type: "workspace.prepared",
  payload: {
    baseCommit: null,
    from: "prepare",
    repos: dirs.map((dir) => ({
      repository: `example-org/${dir}`,
      dir,
      branch: "ofs/search",
      baseCommit: FIRST,
    })),
  },
});

export const changed = (paths: string[], dir = "storefront"): NewEvent => ({
  type: "workspace.committed",
  payload: {
    visit: 1,
    repository: REPO,
    dir,
    commit: FIRST,
    paths,
    pathCount: paths.length,
  },
});

/** A review that asks for changes, with a finding for each file and line. */
export const found = (...at: [file: string, line: number][]): NewEvent => ({
  type: "output.accepted",
  payload: {
    visit: 1,
    attempt: 1,
    outputs: {
      verdict: "changes_requested",
      criteria: [],
      findings: at.map(([file, line]) => ({
        file,
        line,
        severity: "major",
        description: `About ${file}`,
        blocks: "merge",
      })),
    },
  },
});

/** A review that names, for each criterion it answers as met, the files and lines that show it. */
export const shown = (
  ...places: { file: string; line: number }[]
): NewEvent => ({
  type: "output.accepted",
  payload: {
    visit: 1,
    attempt: 1,
    outputs: {
      verdict: "approved",
      criteria: [{ id: "AC1", met: true, evidence: "It holds.", places }],
      findings: [],
    },
  },
});

interface Given {
  replies?: readonly GhReply[];
  /** The files of the workspace, from its folder; without them there is no workspace. */
  files?: readonly string[];
  /** Links in the workspace: where each is, and what it leads to. */
  links?: readonly (readonly [at: string, to: string])[];
  env?: NodeJS.ProcessEnv;
  server?: Partial<AppServerOptions>;
}

export function useEditorHome() {
  const pullHome = usePullHome();
  return async (events: readonly NewEvent[], given: Given = {}) => {
    const { replies = [], files, links = [], env, server } = given;
    /** The addresses the server handed to the machine. */
    const opened: string[] = [];
    const home = await pullHome(replies, [STARTED, ...events], {
      ...(env && { env }),
      server: {
        openAddress: async (address) => {
          opened.push(address);
          return true;
        },
        ...server,
      },
    });
    const place = (name: string) => {
      const path = join(home.workspace, name);
      mkdirSync(dirname(path), { recursive: true });
      return path;
    };
    for (const name of files ?? []) writeFileSync(place(name), "one\ntwo\n");
    for (const [at, to] of links) symlinkSync(to, place(at));
    return { ...home, opened };
  };
}
