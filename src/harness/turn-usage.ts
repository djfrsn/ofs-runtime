/**
 * The usage the driver records for one turn: the tokens the agent reported, the cost it reported
 * (turned from the session's cumulative figure into this turn's), and, when it reported no cost
 * and the turn's model has a price, the runtime's own estimate.
 *
 * The estimate is computed **once**, here, where the turn's usage is recorded, and kept with the
 * prices it used: a later correction to the price table does not rewrite what an old turn was
 * estimated at. A reported cost is never overwritten and never estimated over.
 *
 * The estimate prices exactly the tokens the same turn records, so a reader can redo the
 * arithmetic from the fields in front of them (decision 361).
 */
import type { Usage as AcpUsage } from "@agentclientprotocol/sdk";
import type { EventOf } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import type { EstimatePrices, TurnRequest, TurnUsage } from "../model/types.js";
import type { HarnessEvent } from "./events.js";
import { priceOf, type PriceTable, type PricedModel } from "./prices.js";

export interface TurnUsageInput {
  /** The usage the agent sent with its `session/prompt` response, when it sent any. */
  reported: AcpUsage | null | undefined;
  /** The last cost the agent reported during the turn, cumulative for its session. */
  costUsd: number | undefined;
  /**
   * That same cumulative cost at the end of the previous turn of this session: kept with a live
   * session, read from the task's log for a loaded one.
   */
  previousCostUsd: number | undefined;
  /** The model that answered, as the turn records it. */
  model: string | undefined;
  /** The adapter the turn ran on; it chooses the alias table of the prices. */
  adapter: string;
  prices: PriceTable;
}

/** Rounded fine enough that no turn of a priced model estimates to zero. */
const round = (usd: number) => Math.round(usd * 1e9) / 1e9;

const atLeastZero = (n: number) => (n > 0 ? n : 0);

/**
 * What a turn's tokens cost at `price`, in USD. Cached reads and cache writes are priced
 * separately and taken out of the input tokens, which count every input token of the turn.
 */
export function estimateCost(usage: TurnUsage, price: PricedModel): number {
  const cachedRead = usage.cachedReadTokens ?? 0;
  const cachedWrite = usage.cachedWriteTokens ?? 0;
  const plainInput = atLeastZero(
    (usage.inputTokens ?? 0) - cachedRead - cachedWrite,
  );
  const usd =
    (plainInput * price.input +
      cachedRead * price.cachedInput +
      cachedWrite * price.cacheWrite +
      (usage.outputTokens ?? 0) * price.output) /
    1_000_000;
  return round(usd);
}

/** The prices as the estimate keeps them. */
function estimatePrices(price: PricedModel): EstimatePrices {
  return {
    model: price.model,
    source: price.source,
    input: price.input,
    cachedInput: price.cachedInput,
    cacheWrite: price.cacheWrite,
    output: price.output,
  };
}

/** The tokens of the ACP usage, with the cached split beside the totals it is part of. */
function tokensOf(reported: AcpUsage): TurnUsage {
  const usage: TurnUsage = {
    inputTokens:
      reported.inputTokens +
      (reported.cachedReadTokens ?? 0) +
      (reported.cachedWriteTokens ?? 0),
    outputTokens: reported.outputTokens,
  };
  if (
    reported.cachedReadTokens !== null &&
    reported.cachedReadTokens !== undefined
  )
    usage.cachedReadTokens = reported.cachedReadTokens;
  if (
    reported.cachedWriteTokens !== null &&
    reported.cachedWriteTokens !== undefined
  )
    usage.cachedWriteTokens = reported.cachedWriteTokens;
  return usage;
}

/** The events that say which session a turn ran in, how it was opened and what it reported. */
const SESSION_COST_EVENTS = [
  "session.configured",
  "session.started",
  "session.resumed",
  "turn.completed",
] as const;

/**
 * The last total of `sessionId` in the events of its conversation, or undefined when they hold no
 * reported cost for it.
 *
 * A turn recorded before `sessionCostUsd` existed holds only its `costUsd`. The first such turn
 * of a session, and the first after the session was loaded, was recorded with the whole total;
 * every other one with its share, which is added.
 */
function lastTotal(
  events: ReadonlyArray<EventOf<(typeof SESSION_COST_EVENTS)[number]>>,
  sessionKey: string,
  sessionId: string,
): number | undefined {
  let total: number | undefined;
  let current: string | null = null;
  let loaded = false;
  for (const event of events) {
    if (event.payload.sessionKey !== sessionKey) continue;
    if (event.type !== "turn.completed") {
      current = event.payload.sessionId;
      if (event.type === "session.configured" && current === sessionId)
        loaded ||= event.payload.action === "load";
      continue;
    }
    const { costUsd, sessionCostUsd } = event.payload.usage ?? {};
    if (current !== sessionId || costUsd === undefined) continue;
    total = sessionCostUsd ?? (loaded ? costUsd : (total ?? 0) + costUsd);
    loaded = false;
  }
  return total;
}

/**
 * Reads the total a session last reported from the task's log in `store`: when a session is
 * loaded again, the total before the turn is only there (`AcpAgentDriverOptions.previousCost`).
 */
export function previousCostIn(store: Pick<Store, "eventsOf">) {
  return (
    turn: Pick<TurnRequest, "taskId" | "sessionKey">,
    sessionId: string,
  ): number | undefined =>
    lastTotal(
      store.eventsOf(turn.taskId, SESSION_COST_EVENTS),
      turn.sessionKey,
      sessionId,
    );
}

/** This turn's share of a cumulative cost: what it grew by, or the whole figure when it fell. */
function turnCost(total: number, previous: number | undefined): number {
  return previous !== undefined && total >= previous ? total - previous : total;
}

/**
 * The usage to record for a turn, or undefined when the agent reported neither tokens nor a cost.
 * A turn that reported tokens but no cost gets `estimatedCostUsd` when its model has a price.
 */
export function turnUsage(input: TurnUsageInput): TurnUsage | undefined {
  const usage: TurnUsage = input.reported ? tokensOf(input.reported) : {};
  if (input.costUsd !== undefined) {
    usage.costUsd = turnCost(input.costUsd, input.previousCostUsd);
    usage.sessionCostUsd = input.costUsd;
    return usage;
  }
  if (Object.keys(usage).length === 0) return undefined;
  const price = priceOf(input.prices, input.adapter, input.model);
  if (price === undefined) return usage;
  usage.estimatedCostUsd = estimateCost(usage, price);
  usage.estimatePrices = estimatePrices(price);
  return usage;
}

/**
 * The transcript event of a turn's usage. `reportedCostUsd` is the figure the adapter sent, which
 * may be cumulative for its session; `usage.costUsd` is this turn's share of it.
 */
export function usageEvent(
  sessionKey: string,
  usage: TurnUsage,
  reportedCostUsd: number | undefined,
): Extract<HarnessEvent, { type: "usage" }> {
  const event: Extract<HarnessEvent, { type: "usage" }> = {
    type: "usage",
    sessionKey,
  };
  if (usage.inputTokens !== undefined) event.inputTokens = usage.inputTokens;
  if (usage.outputTokens !== undefined) event.outputTokens = usage.outputTokens;
  if (reportedCostUsd !== undefined) event.reportedCostUsd = reportedCostUsd;
  if (usage.estimatedCostUsd !== undefined)
    event.estimatedCostUsd = usage.estimatedCostUsd;
  return event;
}
