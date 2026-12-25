import { type BenchSection, type BenchState } from "../workbench/bench.tsx";
import { AgentText } from "./agent-text.tsx";
import { LineFold } from "./line-fold.tsx";
import {
  PullCheckRows,
  PullChecks,
  PullNote,
  PullOthers,
  PullWords,
} from "./pull-checks.tsx";
import { ChecksCount, type CheckLook } from "./pull-mark.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const URL = "https://github.com/example-org/storefront/pull/132";

/** The ring with its count, of checks that stand so. */
const tally = (...looks: readonly CheckLook[]) => (
  <ChecksCount
    checks={{
      list: looks.map((look, at) => ({
        id: String(at),
        name: "test",
        look,
        word: "",
        time: "",
      })),
    }}
  />
);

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
          tally={tally("fail", "none", "run", "wait", "ok")}
          failed={["test"]}
          open
          age={
            <>
              <code>7c2e9a1</code> · read 4s ago
            </>
          }
        >
          <PullOthers text="1 failed · 1 stopped · 1 running · 1 waiting · GitHub Actions" />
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
        tally={tally("ok")}
        open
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
        <LineFold look="line" title="1 skipped" open>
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
        </LineFold>
      </PullChecks>
    ),
  },
  {
    name: "closed: all passed, one failed, several failed",
    draw: () => (
      <div>
        <PullChecks tally={tally("ok", "ok")} age="read 4s ago" />
        <PullChecks tally={tally("ok", "fail")} failed={["test-windows"]} />
        <PullChecks
          tally={tally("fail", "fail", "fail")}
          failed={["test-windows", "lint", "build"]}
        />
      </div>
    ),
  },
  {
    name: "not read yet",
    draw: () => (
      <div>
        <PullWords />
        <PullChecks tally="Reading them from the forge" />
      </div>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <div>
        <PullChecks
          tally={tally("ok", "fail")}
          failed={[UNBROKEN, "test", "lint"]}
          open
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
