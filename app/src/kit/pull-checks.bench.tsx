import { type BenchSection, type BenchState } from "../workbench/bench.tsx";
import { AgentText } from "./agent-text.tsx";
import {
  PullCheckRows,
  PullChecks,
  DocumentEntry,
  EntriesHead,
  PullEntries,
  PullEntry,
  PullFold,
  PullNote,
  PullWords,
} from "./pull-checks.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const URL = "https://github.com/example-org/storefront/pull/132";
const TITLE = `CI checks on #${132}`;

const PULL_CHECK_STATES: readonly BenchState[] = [
  {
    name: "a check in each state, and the description",
    draw: (surface) => (
      <div>
        <PullWords>
          <AgentText>
            <p>The index is swapped when it is whole.</p>
          </AgentText>
        </PullWords>
        <PullChecks
          title={TITLE}
          tally="1 failed · 1 of 5 passed · GitHub Actions"
          age={
            <>
              <code>7c2e9a1</code> · read 4s ago
            </>
          }
        >
          <PullCheckRows
            label={`Checks, on ${surface}`}
            checks={[
              {
                id: "a",
                name: "test",
                look: "fail",
                state: "Failed",
                detail: "Required · Run the tests",
                time: "2m 14s",
                url: URL,
              },
              {
                id: "b",
                name: "deploy",
                look: "stopped",
                state: "Stopped",
                detail: "Preview",
                time: "4s",
              },
              {
                id: "c",
                name: "build",
                look: "live",
                state: "Running",
                detail: "Bundle the page",
                time: "1m 02s",
                url: URL,
              },
              {
                id: "d",
                name: "report",
                look: "wait",
                state: "Queued",
                detail: "",
                time: "",
              },
              {
                id: "e",
                name: "lint",
                look: "ok",
                state: "Passed",
                detail: "CI",
                time: "18s",
                url: URL,
              },
            ]}
          />
        </PullChecks>
      </div>
    ),
  },
  {
    name: "old, of another commit, and with some folded",
    draw: (surface) => (
      <PullChecks
        title={TITLE}
        tally="1 of 1 passed · GitHub Actions"
        age={
          <>
            <code>7c2e9a1</code> · read 4m ago
          </>
        }
      >
        <PullNote tone="warn">
          This is what was read 4m ago and may have changed since: the forge
          could not be reached.
        </PullNote>
        <PullNote tone="plain">
          These checks are of <code>7c2e9a1</code>, which this task did not
          push.
        </PullNote>
        <PullFold text="1 skipped">
          <PullCheckRows
            label={`Skipped, on ${surface}`}
            checks={[
              {
                id: "a",
                name: "browser",
                look: "stopped",
                state: "Skipped",
                detail: "CI",
                time: "0s",
              },
            ]}
          />
        </PullFold>
      </PullChecks>
    ),
  },
  {
    name: "not read yet",
    draw: () => (
      <div>
        <PullWords />
        <PullChecks title={TITLE} tally="Reading them from the forge" />
      </div>
    ),
  },
  {
    name: "beside the task",
    draw: () => (
      <PullEntries note="Not built yet: the changed files.">
        <EntriesHead text="Pull request" count={1} />
        <PullEntry
          number={132}
          title="Build the search index at night"
          text="Open · 2 of 3 checks passed, 1 running"
          url={URL}
        />
        <EntriesHead text="Documents" count={2} />
        <DocumentEntry
          title="Design: the nightly index"
          text="HTML · from plan · v2"
          look="page"
          to="/storefront/tasks/t-made01?view=documents&doc=design.html"
        />
        <DocumentEntry
          title="notes.md"
          text="Markdown · attached by sam at start"
          look="text"
          to="/storefront/tasks/t-made01?view=documents&doc=notes.md"
        />
      </PullEntries>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <div>
        <PullEntry number={1320456} title={LONG} text={LONG} url={URL} />
        <PullChecks
          title="CI checks on #1320456"
          tally={LONG}
          age="read 59m ago"
        >
          <PullNote tone="warn">{UNBROKEN}</PullNote>
          <PullCheckRows
            label={`Long checks, on ${surface}`}
            checks={[
              {
                id: "a",
                name: UNBROKEN,
                look: "ok",
                state: "Passed",
                detail: LONG,
                time: "59m 59s",
              },
              {
                id: "b",
                name: "test",
                look: "fail",
                state: "Failed",
                detail: LONG,
                time: "11h 04m",
                url: URL,
              },
            ]}
          />
        </PullChecks>
      </div>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "pull-checks",
    title: "Checks of a pull request",
    states: PULL_CHECK_STATES,
  },
];
