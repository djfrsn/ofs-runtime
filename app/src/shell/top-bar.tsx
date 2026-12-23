/** The top bar: where the reader is, whether the runner is alive, and the runtime's version. */
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { LiveState } from "../data/live.ts";
import type { OverviewData } from "../data/reads.ts";
import { Command } from "../kit/command.tsx";
import { Popover } from "../kit/overlay.tsx";
import { StateMark } from "../kit/state-mark.tsx";
import { Text } from "../kit/text.tsx";
import type { PageEntry, PageModule, PageProps } from "../pages/registry.ts";
import { pageCode } from "./page.tsx";
import "./top-bar.css";

/** The window's title: the name of what is shown, then its factory. */
function useWindowTitle(page: string, factory: string | undefined): void {
  useEffect(() => {
    const names = [page, factory, "ofs control room"];
    document.title = names.filter((name) => name !== undefined).join(" · ");
  }, [page, factory]);
}

/** The page's own steps, the last of them where the reader is and the window's title. */
function OwnCrumbs(props: {
  readonly crumbs: NonNullable<PageModule["crumbs"]>;
  readonly at: PageProps;
  readonly page: string;
  readonly factory: string | undefined;
}) {
  const crumbs = props.crumbs(props.at);
  useWindowTitle(crumbs.at(-1)?.label ?? props.page, props.factory);
  return crumbs.map(({ label, to }, place) => (
    <li
      key={`${label}/${to ?? ""}`}
      className="shell-crumb"
      data-own
      aria-current={place === crumbs.length - 1 ? "page" : undefined}
      title={label}
    >
      {to === undefined ? label : <a href={to}>{label}</a>}
    </li>
  ));
}

/** After the factory: the steps the page gives, or else the name the frame has for it. */
function PageCrumbs(props: {
  readonly page: string;
  readonly factory: string | undefined;
  readonly entry: PageEntry;
  readonly at: PageProps;
}) {
  const { page, factory } = props;
  const { data } = useQuery(pageCode(props.entry));
  if (data?.crumbs !== undefined)
    return (
      <OwnCrumbs
        crumbs={data.crumbs}
        at={props.at}
        page={page}
        factory={factory}
      />
    );
  return <NamedCrumb page={page} factory={factory} />;
}

function NamedCrumb(props: {
  readonly page: string;
  readonly factory: string | undefined;
}) {
  useWindowTitle(props.page, props.factory);
  return (
    <li className="shell-crumb" aria-current="page" title={props.page}>
      {props.page}
    </li>
  );
}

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

function RunnerDetail(props: {
  readonly runner: Runner;
  readonly slots: string;
}) {
  const { runner, slots } = props;
  if (runner === "online")
    return <Text text={`It works on the queued tasks: ${slots} are in use.`} />;
  if (runner === "offline")
    return (
      <>
        <Text text="No runner is alive, so queued tasks wait. This page does not start one: use the command in your terminal." />
        <Command command="ofs start" />
      </>
    );
  return (
    <Text text="The control room's server has not said whether a runner is alive. The page asks it again by itself." />
  );
}

/** A pill that says whether a runner is alive; pressed, it says more. */
function RunnerState(props: {
  readonly data: OverviewData | undefined;
  readonly failed: boolean;
}) {
  const { data, failed } = props;
  const runner = runnerOf(data, failed);
  const { slotsUsed = 0, limit = 0 } = data?.machine ?? {};
  return (
    <Popover
      title="Runner"
      trigger={
        <button type="button" className="shell-runner" data-runner={runner}>
          <span className="shell-runner-mark" />
          {WORDS[runner]}
        </button>
      }
    >
      <RunnerDetail runner={runner} slots={`${slotsUsed} of ${limit} slots`} />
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

export function TopBar(props: {
  /** The name of the factory the page is of; undefined for a page of no one factory. */
  readonly factory: string | undefined;
  /** The name of the page. */
  readonly page: string;
  readonly data: OverviewData | undefined;
  /** The server did not answer the last time it was asked. */
  readonly failed: boolean;
  /** The runtime's version; undefined until the server has said it. */
  readonly version: string | undefined;
  /** Whether the page hears of changes; undefined while it still connects. */
  readonly live: LiveState | undefined;
  /** The page that is built for the address, and where it is: it may give steps of its own. */
  readonly built?:
    | { readonly entry: PageEntry; readonly at: PageProps }
    | undefined;
}) {
  const { factory, page, data, failed, version, live, built } = props;
  return (
    <header className="shell-top">
      <nav aria-label="Where you are" className="shell-where">
        <ol className="shell-crumbs">
          {factory !== undefined && (
            <li className="shell-crumb" title={factory}>
              {factory}
            </li>
          )}
          {built === undefined ? (
            <NamedCrumb page={page} factory={factory} />
          ) : (
            <PageCrumbs
              key={`${built.entry.id}/${built.entry.of ?? "list"}`}
              page={page}
              factory={factory}
              entry={built.entry}
              at={built.at}
            />
          )}
        </ol>
      </nav>
      <NotLive live={live} />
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
