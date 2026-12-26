/** The top bar: where the reader is, whether the runner is alive, and the runtime's version. */
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { LiveState } from "../data/live.ts";
import type { OverviewData } from "../data/reads.ts";
import { Popover } from "../kit/overlay.tsx";
import { StateMark } from "../kit/state-mark.tsx";
import { Text } from "../kit/text.tsx";
import { isCut } from "../kit/title.tsx";
import { Tooltip } from "../kit/tooltip.tsx";
import type { Crumb } from "../pages/registry.ts";
import { FactoryNumbers } from "./headlines.tsx";
import { RunnerPopoverBody, stepsLeft } from "./runner-popover.tsx";
import type { FactoryName } from "./sidebar.tsx";
import "./top-bar.css";

/** What the server last said of the runner. */
type Runner = "loading" | "unavailable" | "online" | "offline";

const WORDS = {
  loading: "Runner loading",
  unavailable: "Runner unavailable",
  online: "Runner online",
  offline: "Runner offline",
} satisfies Record<Runner, string>;

function runnerOf(data: OverviewData | undefined, failed: boolean): Runner {
  if (data === undefined) return failed ? "unavailable" : "loading";
  return data.machine.runtimeAlive ? "online" : "offline";
}

/** A pill that says whether a runner is alive; pressed, it says more. */
function RunnerState(props: {
  readonly data: OverviewData | undefined;
  readonly failed: boolean;
}) {
  const { data, failed } = props;
  const runner = runnerOf(data, failed);
  const left = data?.machine.handingOver;
  const words =
    left === undefined || runner !== "online"
      ? WORDS[runner]
      : `Handing over, ${stepsLeft(left)}`;
  return (
    <Popover
      title="Local runner"
      trigger={
        <button type="button" className="shell-runner" data-runner={runner}>
          <span className="shell-runner-mark" />
          <span className="shell-runner-word">{words}</span>
        </button>
      }
    >
      {data === undefined ? (
        <Text text="The control room's server has not said whether a runner is alive. The page asks it again by itself." />
      ) : (
        <RunnerPopoverBody data={data} />
      )}
    </Popover>
  );
}

const two = (part: number) => String(part).padStart(2, "0");

/** `14:05`, where the reader is. */
const clock = (at: Date) => `${two(at.getHours())}:${two(at.getMinutes())}`;

/**
 * Said only while the page does not follow the server: what it shows may then be old. While it is
 * live the bar is as the design has it, and the Dashboard says so.
 */
function NotLive({ live }: { readonly live: LiveState | undefined }) {
  return (
    <span role="status" className="shell-live">
      {live?.kind === "paused" && (
        <>
          <StateMark state="warn" />
          Paused since {clock(live.since)} · retrying
        </>
      )}
      {live?.kind === "never" && (
        <>
          <StateMark state="none" />
          Never connected · retrying
        </>
      )}
    </span>
  );
}

/** A step's name. One without room is cut, and whole while the pointer or the focus is on it. */
function StepName(props: {
  readonly label: string;
  readonly to?: string | undefined;
}) {
  const { label, to } = props;
  const name = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const drawn = name.current;
    if (drawn === null) return;
    const measure = () => setCut(isCut(drawn));
    measure();
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(drawn);
    return () => sizes.disconnect();
  }, [label, to]);
  return (
    <Tooltip text={label} when={isCut}>
      {to === undefined ? (
        // A stop of the keyboard only while there is more to read than is seen.
        <span ref={name} tabIndex={cut ? 0 : undefined}>
          {label}
        </span>
      ) : (
        <a href={to}>{label}</a>
      )}
    </Tooltip>
  );
}

export function TopBar(props: {
  /** The factory the page is of; undefined for a page of no one factory. */
  readonly factory: FactoryName | undefined;
  /** The page is of one of its tasks: the way to it begins with the tasks, not with the factory. */
  readonly ofTask: boolean;
  /** The name of the page. */
  readonly page: string;
  /** The steps after the factory's, where the page has places of its own, in place of its name. */
  readonly crumbs?: readonly Crumb[];
  readonly data: OverviewData | undefined;
  /** The server did not answer the last time it was asked. */
  readonly failed: boolean;
  /** The runtime's version; undefined until the server has said it. */
  readonly version: string | undefined;
  /** Whether the page hears of changes; undefined while it still connects. */
  readonly live: LiveState | undefined;
  /** What the page has in the bar; false for a page that has nothing there. */
  readonly own?: ReactNode;
}) {
  const { own = false } = props;
  const { factory, data, failed, version, live } = props;
  const { crumbs = [] } = props;
  const steps = crumbs.length > 0 ? crumbs : [{ label: props.page }];
  return (
    <header className="shell-top">
      <nav aria-label="Where you are" className="shell-where">
        <ol className="shell-crumbs">
          {factory !== undefined && !props.ofTask && (
            <li className="shell-crumb">
              <StepName label={factory.name} />
            </li>
          )}
          {steps.map(({ label, known, to }, at) => (
            <li
              key={label}
              className="shell-crumb"
              aria-current={at === steps.length - 1 ? "page" : undefined}
              title={known}
            >
              <StepName label={label} to={to} />
            </li>
          ))}
        </ol>
      </nav>
      <NotLive live={live} />
      {own !== false && <div className="shell-top-own">{own}</div>}
      {factory !== undefined && (
        <div className="shell-top-numbers">
          <FactoryNumbers factory={factory.id} look="slim" />
        </div>
      )}
      <RunnerState data={data} failed={failed} />
      {version !== undefined && (
        <span className="shell-version" title="The version of the runtime">
          <span className="kit-spoken">Version </span>
          {version}
        </span>
      )}
    </header>
  );
}
