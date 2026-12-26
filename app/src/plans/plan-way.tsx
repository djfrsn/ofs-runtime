/**
 * The way from the Dashboard to the plans: one row at the foot of a factory's card, with the current
 * plan and its progress. Nothing where the factory keeps no plans, or none of them is under way.
 */
import type { ReactNode } from "react";
import { currentOf, planTally } from "./model.ts";
import { Bar, Chevron, FailMark, Of } from "./plan-parts.tsx";
import { plansAddress, usePlans } from "./reads.ts";
import "./plans.css";

export function PlanWay({ factory }: { readonly factory: string }) {
  const { data, isError, has } = usePlans(factory);
  if (data === undefined)
    return (
      has &&
      !isError && (
        <div className="ofs-plans-way" role="status">
          <span className="kit-spoken">Loading the plan</span>
          <span className="ofs-plans-bone" aria-hidden="true" />
        </div>
      )
    );
  const way = (words: ReactNode) => (
    <a className="ofs-plans-way" href={plansAddress(factory)}>
      {words}
      <Chevron />
    </a>
  );
  const current = currentOf(data.plans ?? []);
  if (current !== undefined) {
    const tally = planTally(current);
    return way(
      <>
        <span className="ofs-plans-way-label">Plan </span>
        <span className="ofs-plans-way-title" title={current.goal}>
          {current.goal}{" "}
        </span>
        <Bar tally={tally} />
        <Of tally={tally} />
      </>,
    );
  }
  if (data.unread.length === 0) return null;
  return way(
    <>
      <FailMark />
      <span className="ofs-plans-way-title">Plan can’t be read</span>
    </>,
  );
}
