/** Whether the page hears of changes, in words: the top bar's badge, and a line a page may have. */
import { createContext, useContext } from "react";
import type { LiveState } from "../data/live.ts";
import { Fact, Facts } from "../kit/facts.tsx";

const two = (part: number) => String(part).padStart(2, "0");

/** `14:05`, where the reader is. */
const clock = (at: Date) => `${two(at.getHours())}:${two(at.getMinutes())}`;

/** Any time has the width of this one: the badge is as wide before it pauses as after. */
const NO_TIME = "00:00";

/** What is said in each state, with its mark. */
export function liveWords(live: LiveState) {
  const since = live.kind === "paused" ? clock(live.since) : NO_TIME;
  return {
    live: { state: "ok", words: "Live · updated just now" },
    paused: { state: "warn", words: `Paused since ${since} · retrying` },
    never: { state: "none", words: "Never connected · retrying" },
  } as const;
}

const LiveContext = createContext<LiveState>({ kind: "never" });

export const LiveProvider = LiveContext.Provider;

/** The badge's words in a page. The badge announces them, so this does not. */
export function LiveFact() {
  const live = useContext(LiveContext);
  const { state, words } = liveWords(live)[live.kind];
  return (
    <Facts look="note">
      <Fact state={state} label={words} />
    </Facts>
  );
}
