/**
 * The header: the product name, the navigation, the theme switcher, the "read-only" note and the
 * event-feed badge. It never makes the page scroll sideways, so it has three layouts, by the
 * width of the window (the breakpoints are in `styles.css`):
 *
 * - from `nav` up, one row with the navigation's labels;
 * - under `nav`, one row with the navigation's icons alone. The labels stay in the markup for the
 *   keyboard, the tooltip and a screen reader;
 * - under `sm` (a phone), two rows: the navigation's icons have the second row to themselves.
 *
 * In each of them the words of the feed badge are what gives way when a theme's type is wider.
 */
import type { ChangeEvent } from "react";
import { clock } from "../format.ts";
import { cx } from "../kit/cx.ts";
import { Icon, Mark } from "../kit/icons.tsx";
import { VisuallyHidden } from "../kit/text.tsx";
import type { FeedState } from "../data/feed.ts";
import {
  type ThemeId,
  type ThemeList,
  themeDescription,
  themeIn,
} from "../theme/themes.ts";
import { NAV, navGroup, type ViewId } from "./routes.ts";

export const PRODUCT = "ofs control room";

function NavLinks(props: {
  readonly current: ViewId | null;
  readonly openGates: number | null;
}) {
  const active = navGroup(props.current);
  return (
    <nav
      aria-label="Views"
      data-slot="nav"
      className="flex gap-3xs max-sm:order-last max-sm:w-full"
    >
      {NAV.map((entry) => {
        const isActive = entry.view === active;
        const count =
          entry.view === "inbox" &&
          props.openGates !== null &&
          props.openGates > 0
            ? props.openGates
            : null;
        return (
          <a
            key={entry.view}
            href={entry.href}
            title={entry.label}
            aria-current={isActive ? "page" : undefined}
            data-slot="nav-link"
            data-active={isActive ? "true" : undefined}
            className={cx(
              "focus-ring flex items-center gap-xs rounded-nav px-sm py-2xs no-underline hover:bg-nav-active hover:text-ink",
              isActive ? "bg-nav-active font-semibold text-ink" : "text-muted",
            )}
          >
            <Icon name={entry.icon} />
            <span className="max-nav:sr-only">{entry.label}</span>
            {count === null ? null : (
              <span
                data-slot="nav-count"
                title={`${count} open gates`}
                className="rounded-badge bg-accent px-2xs text-xs font-semibold text-on-accent"
              >
                {count}
                <VisuallyHidden> open gates</VisuallyHidden>
              </span>
            )}
          </a>
        );
      })}
    </nav>
  );
}

/**
 * The state of this page's event feed, which is not the state of the runtime: the overview says
 * that in its own words. The badge names what it is about, so "live" is never read as "a
 * runtime process is running" (decision 192).
 */
function FeedBadge(props: { readonly state: FeedState }) {
  const { state } = props;
  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="feed-badge"
      data-live={state.live ? "true" : "false"}
      title={
        state.live
          ? "This page’s feed of new events: a new event in any factory shows within about a second. It says nothing about whether a runtime process is running."
          : "The page lost its connection to ofs ui and is trying again"
      }
      className={cx(
        // The last thing in the row gives way first: a theme with wider type cuts these words
        // short, and the page never scrolls sideways for its header. On a phone's first row it
        // takes the room the row has left and no more (a basis of nothing, so it never wraps onto
        // a row of its own), and stays at the row's end.
        "flex min-w-0 items-center gap-xs whitespace-nowrap text-sm max-sm:flex-1 max-sm:basis-0 max-sm:justify-end",
        state.live ? "text-muted" : "font-semibold text-ink",
      )}
    >
      <span
        aria-hidden="true"
        data-slot="feed-dot"
        className={cx(
          "inline-block size-2 shrink-0 rounded-round frame border-current",
          state.live ? "bg-current text-ink-2" : "bg-transparent",
        )}
      />
      <span className="truncate">
        {state.live
          ? "event feed: live"
          : `event feed: not live since ${clock(state.since)} · retrying`}
      </span>
    </div>
  );
}

function ThemeSwitcher(props: {
  readonly themes: ThemeList;
  readonly theme: ThemeId;
  readonly onTheme: (theme: ThemeId) => void;
}) {
  const onChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const chosen = themeIn(props.themes, event.target.value);
    if (chosen !== null) props.onTheme(chosen.id);
  };
  return (
    <label
      data-slot="theme-switcher"
      className="flex items-center gap-xs text-sm text-muted"
    >
      <span className="max-lg:sr-only">Theme</span>
      <select
        value={props.theme}
        onChange={onChange}
        data-slot="theme-select"
        className="focus-ring cursor-pointer rounded-button frame-button border-line-strong bg-button px-2xs text-sm text-ink"
      >
        {props.themes.themes.map((theme) => (
          <option
            key={theme.id}
            value={theme.id}
            title={themeDescription(theme.id)}
          >
            {theme.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Header(props: {
  readonly current: ViewId | null;
  readonly openGates: number | null;
  readonly feed: FeedState;
  readonly themes: ThemeList;
  readonly theme: ThemeId;
  readonly onTheme: (theme: ThemeId) => void;
}) {
  return (
    <header
      data-slot="header"
      className="sticky top-0 z-10 flex h-header items-center gap-lg frame-b border-line bg-header px-lg max-md:gap-sm max-md:px-md max-sm:h-header-tall max-sm:flex-wrap max-sm:content-center max-sm:gap-y-2xs"
    >
      <a
        href="#/"
        aria-label={`${PRODUCT}: overview`}
        data-slot="brand"
        className="focus-ring flex items-center gap-sm whitespace-nowrap text-md font-bold no-underline"
      >
        <Mark />
        <span>
          ofs
          <span className="font-normal text-muted max-lg:hidden">
            {" "}
            control room
          </span>
        </span>
      </a>
      <NavLinks current={props.current} openGates={props.openGates} />
      <div className="flex-1 max-sm:hidden" />
      <ThemeSwitcher
        themes={props.themes}
        theme={props.theme}
        onTheme={props.onTheme}
      />
      <span
        data-slot="readonly-note"
        title="This page cannot change anything: answers, cancels and retries happen in your terminal"
        className="rounded-badge frame-badge border-line px-xs text-sm text-muted max-lg:hidden"
      >
        read-only
      </span>
      <FeedBadge state={props.feed} />
    </header>
  );
}
