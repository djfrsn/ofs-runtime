import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Row, Stack } from "./layout.tsx";
import { NowCard, NowLine, type NowWords } from "./now.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const EACH: readonly NowWords[] = [
  {
    tone: "run",
    icon: "agent",
    state: "Agent working",
    time: "14m",
    now: "Running tests · 8s ago",
    who: { text: "Implementer · Opus 5.6", adapter: "claude-code" },
  },
  {
    tone: "quiet",
    icon: "quiet",
    state: "Agent quiet",
    time: "6m",
    now: "Last ran tests",
    who: { text: "Implementer · Opus 5.6 · turn 21m", adapter: "claude-code" },
  },
  {
    tone: "run",
    icon: "checks",
    state: "Check running",
    time: "40s",
    now: "browser",
  },
  {
    tone: "run",
    icon: "checks",
    state: "Checks running",
    time: "2m",
    now: "browser",
    count: { done: 2, of: 3 },
  },
  {
    tone: "run",
    icon: "fixing",
    state: "Fixing a failed check",
    time: "3m",
    now: "browser · attempt 2/3",
    who: { text: "Implementer · Opus 5.6", adapter: "claude-code" },
  },
  {
    tone: "run",
    icon: "review",
    state: "In review",
    time: "5m",
    now: "Round 2",
    who: { text: "Reviewer · GPT-6.3 Astra", adapter: "codex" },
  },
  {
    tone: "run",
    icon: "back",
    state: "Sent back by review",
    time: "4m",
    now: "3 points",
    who: { text: "Implementer · Opus 5.6", adapter: "claude-code" },
  },
  {
    tone: "wait",
    icon: "forge",
    state: "Waiting for GitHub checks",
    time: "7m",
    count: { done: 4, of: 6 },
  },
  {
    tone: "wait",
    icon: "forge",
    state: "Waiting for GitHub checks",
    time: "2m",
    now: "Rerun: browser-linux",
    count: { done: 5, of: 6 },
  },
  {
    tone: "wait",
    icon: "land",
    state: "Waiting for landing slot",
    time: "11m",
    now: "After: Round prices the same way everywhere",
  },
  {
    tone: "run",
    icon: "land",
    state: "Landing",
    time: "3m",
    now: "Checks on newest main",
  },
  {
    tone: "ok",
    icon: "land",
    state: "Landed",
    time: "just now",
    now: "Pushed to main",
  },
  {
    tone: "wait",
    icon: "machine",
    state: "Waiting for local machine",
    time: "4m",
    now: "Next: browser",
  },
  {
    tone: "wait",
    icon: "limit",
    state: "Waiting for usage limit",
    time: "38m",
    now: "Resumes 14:30",
    who: { text: "Claude Code · weekly limit", adapter: "claude-code" },
  },
  {
    tone: "run",
    icon: "command",
    state: "Command running",
    time: "12s",
    now: "Deliver",
  },
  {
    tone: "you",
    icon: "you",
    state: "Waiting on you",
    time: "6m",
    now: "Is this the right scope for the change?",
  },
  {
    tone: "held",
    icon: "held",
    state: "Held",
    now: "No agent is named that may do its next turn",
  },
  {
    tone: "quiet",
    icon: "queued",
    state: "Queued",
    time: "2m",
    now: "Waiting for a runner slot",
  },
  {
    tone: "warn",
    icon: "offline",
    state: "Paused",
    now: "Runner stopped · resumes from last step",
  },
  {
    tone: "warn",
    icon: "offline",
    state: "Queued",
    time: "9m",
    now: "Runner offline",
  },
  {
    tone: "fail",
    icon: "failed",
    state: "Failed",
    time: "2h ago",
    now: "browser · 3/3 attempts",
  },
  {
    tone: "quiet",
    icon: "cancelled",
    state: "Cancelled",
    time: "yesterday",
    now: "No longer needed",
    who: { text: "sam", kind: "person" },
  },
  {
    tone: "ok",
    icon: "done",
    state: "Completed",
    time: "3h ago",
    now: "Merged into main",
  },
];

const LONGEST: readonly NowWords[] = [
  {
    tone: "run",
    icon: "checks",
    state: "Checks running",
    time: "yesterday",
    now: UNBROKEN,
    count: { done: 118, of: 240 },
    who: { text: LONG, adapter: "claude-code" },
  },
  { tone: "you", icon: "you", state: "Waiting on you", time: "3d", now: LONG },
];

const cards = (all: readonly NowWords[]) => (
  <Row>
    {all.map((words) => (
      <NowCard key={`${words.state} ${words.now}`} words={words} />
    ))}
  </Row>
);

const lines = (all: readonly NowWords[]) => (
  <Stack>
    {all.map((words) => (
      <NowLine key={`${words.state} ${words.now}`} words={words} />
    ))}
  </Stack>
);

const STATES: readonly BenchState[] = [
  { name: "each state, as a card", draw: () => cards(EACH) },
  { name: "each state, on a line", draw: () => lines(EACH) },
  { name: "long text, as a card", draw: () => cards(LONGEST) },
  { name: "long text, on a line", draw: () => lines(LONGEST) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "now", title: "NowCard, NowLine", states: STATES },
];
