/** The top bar: where the reader is, whether the runner is alive, and whether the page is live. */
import type { LiveState } from "../data/live.ts";
import type { OverviewData } from "../data/reads.ts";
import { Button } from "../kit/button.tsx";
import { Command } from "../kit/command.tsx";
import { Popover } from "../kit/overlay.tsx";
import { type State, StateMark } from "../kit/state-mark.tsx";
import { Swap } from "../kit/swap.tsx";
import { Text } from "../kit/text.tsx";
import { pageAddress } from "./address.ts";
import type { FactoryName } from "./sidebar.tsx";
import "./top-bar.css";

/** What the server last said of the runner. */
type Runner = "loading" | "unavailable" | "alive" | "stopped";

const label = (state: State | "none", words: string) => (
  <>
    <StateMark state={state} />
    {words}
  </>
);

function runnerOf(data: OverviewData | undefined, failed: boolean): Runner {
  if (data === undefined) return failed ? "unavailable" : "loading";
  return data.machine.runtimeAlive ? "alive" : "stopped";
}

function RunnerDetail(props: {
  readonly runner: Runner;
  readonly slots: string;
}) {
  const { runner, slots } = props;
  if (runner === "alive")
    return <Text text={`It works on the queued tasks: ${slots} are in use.`} />;
  if (runner === "stopped")
    return (
      <>
        <Text text="No runner is alive, so queued tasks wait. This page does not start one: run the command in your terminal." />
        <Command command="ofs start" />
      </>
    );
  return (
    <Text text="The control room's server has not said whether a runner is alive. The page asks it again by itself." />
  );
}

function RunnerState(props: {
  readonly data: OverviewData | undefined;
  readonly failed: boolean;
}) {
  const { data, failed } = props;
  const runner = runnerOf(data, failed);
  const { slotsUsed = 0, limit = 0 } = data?.machine ?? {};
  const slots = `${slotsUsed} of ${limit} slots`;
  return (
    <Popover
      title="Runner"
      trigger={
        <Button look="ghost" dense>
          <Swap
            shown={runner}
            choices={[
              { id: "loading", label: label("none", "Runner loading") },
              { id: "unavailable", label: label("none", "Runner unavailable") },
              { id: "alive", label: label("ok", `Runner alive · ${slots}`) },
              {
                id: "stopped",
                label: label("warn", `Runner not alive · ${slots}`),
              },
            ]}
          />
        </Button>
      }
    >
      <RunnerDetail runner={runner} slots={slots} />
    </Popover>
  );
}

const two = (part: number) => String(part).padStart(2, "0");

/** `14:05`, where the reader is. */
const clock = (at: Date) => `${two(at.getHours())}:${two(at.getMinutes())}`;

/** Any time has the width of this one: the badge is as wide before it pauses as after. */
const NO_TIME = "00:00";

function LiveBadge({ live }: { readonly live: LiveState }) {
  const since = live.kind === "paused" ? clock(live.since) : NO_TIME;
  return (
    <span role="status" className="shell-live">
      <Swap
        shown={live.kind}
        choices={[
          { id: "live", label: label("ok", "Live · updated just now") },
          {
            id: "paused",
            label: label("warn", `Paused since ${since} · retrying`),
          },
          { id: "never", label: label("none", "Never connected · retrying") },
        ]}
      />
    </span>
  );
}

export function TopBar(props: {
  readonly factory: FactoryName | undefined;
  /** The name of the page. */
  readonly page: string;
  readonly data: OverviewData | undefined;
  /** The server did not answer the last time it was asked. */
  readonly failed: boolean;
  readonly live: LiveState;
}) {
  const { factory, page, data, failed, live } = props;
  return (
    <header className="shell-top">
      <nav aria-label="Where you are" className="shell-where">
        <ol className="shell-crumbs">
          {factory !== undefined && (
            <li className="shell-crumb">
              <a
                className="shell-crumb-link"
                href={pageAddress(factory.id, "dashboard")}
                title={factory.name}
              >
                {factory.name}
              </a>
            </li>
          )}
          <li className="shell-crumb" aria-current="page" title={page}>
            {page}
          </li>
        </ol>
      </nav>
      <RunnerState data={data} failed={failed} />
      <LiveBadge live={live} />
    </header>
  );
}
