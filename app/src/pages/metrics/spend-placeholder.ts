/** A spend with nothing in it: laid out and not shown while the real one loads. */
import type { CostData, PeriodData, SpendData } from "./spend-reads.ts";

const NO_COST: CostData = {
  usd: null,
  reported: 0,
  estimatedUsd: null,
  estimated: 0,
  notReported: 0,
  inputTokens: null,
  outputTokens: null,
};

const NO_TASKS = { tasks: [], cost: NO_COST, each: null };

const NO_PERIOD: PeriodData = {
  spend: NO_COST,
  scorers: { cost: NO_COST, tasks: [] },
  days: 0,
  dailyUsd: null,
  completed: NO_TASKS,
  merged: { ...NO_TASKS, perThousand: null, agentMs: null, agentMsEach: null },
};

export const SPEND_PLACEHOLDER: SpendData = {
  ...NO_PERIOD,
  now: "",
  range: { kind: "", label: "", from: "", to: "" },
  workers: [],
  automations: [],
  previous: NO_PERIOD,
  agentTime: { ms: null, notRecorded: 0, days: 0 },
  weeks: [],
  byModel: [],
  rework: { rounds: 0, tasks: [], cost: NO_COST },
  byAutomation: [],
  byWorker: [],
  expensive: [],
  definitions: {},
};
