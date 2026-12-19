/**
 * When there are no numbers to show, and why: the factory's state cannot be read (in the words of
 * the read layer), nothing has finished in this scope yet, or nothing finished in this range. An
 * empty range is no dead end: it says how many tasks finished in this scope in all, and offers
 * the next wider range that has something. No number is shown, so no zero stands for "none".
 */
import type { NumbersResponse } from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { EmptyState } from "../../kit/empty-state.tsx";
import { numbersHref } from "./controls.ts";
import { rangeWhere } from "./numbers-format.ts";

function Wider(props: { readonly data: NumbersResponse }) {
  const { data } = props;
  if (data.wider === undefined) {
    return (
      <p data-slot="numbers-wider" className="m-0 mt-sm text-muted">
        No wider range has anything either: another scope does.
      </p>
    );
  }
  const href = numbersHref({
    range: data.wider.kind,
    factory: data.factory ?? "",
    split: data.split,
  });
  return (
    <p data-slot="numbers-wider" className="m-0 mt-sm">
      <a
        href={href}
        data-key={`range:${data.wider.kind}`}
        className="focus-ring font-semibold"
      >
        Show {data.wider.label.toLowerCase()}
      </a>
      <span className="text-muted">
        {` — ${plural(data.wider.tasks, "task")} finished in it.`}
      </span>
    </p>
  );
}

export function NoNumbers(props: { readonly data: NumbersResponse }) {
  const { data } = props;
  if (data.unreadable !== undefined) {
    return (
      <EmptyState
        title="No numbers: the state of this factory cannot be read"
        text={data.unreadable.message}
      />
    );
  }
  if (data.finishedEver === 0) {
    return (
      <EmptyState
        title="No task has finished here yet"
        text="The numbers count tasks that completed, failed or were cancelled. Hand a factory some work, and they appear here as its tasks finish."
        commands={['ofs run "<what you want done>"']}
      />
    );
  }
  return (
    <>
      <EmptyState
        title={`No task finished in this range (${data.range.label.toLowerCase()})`}
        text={`Nothing finished ${rangeWhere(data)}, so there is nothing to count. ${plural(data.finishedEver, "task")} finished in this scope in all.`}
      />
      <Wider data={data} />
    </>
  );
}
