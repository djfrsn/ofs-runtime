/** What a draft says of itself in the list of drafts and on its own page. */
import { agoText } from "../kit/format.ts";
import { bareText, type DraftCount } from "./draft-model.ts";
import { Mark } from "./plan-parts.tsx";
import { countText } from "./queue-acts.ts";
import type { DraftData } from "./queue-reads.ts";
import "./drafts.css";

/** `4m ago`, `yesterday`: when something was edited. */
export function editedText(at: string, now: string): string {
  const ago = agoText(at, now);
  return /^\d/.test(ago) ? `${ago} ago` : ago;
}

/** That an agent is editing it, or when it was edited last. */
export function When(props: {
  readonly draft: DraftData;
  readonly now: string;
}) {
  const { draft, now } = props;
  if (draft.editing)
    return (
      <span className="ofs-drafts-live" data-marked>
        <Mark of="running" />
        Agent editing
      </span>
    );
  return (
    <span>
      {draft.editedAt === undefined
        ? "Not edited yet"
        : `Edited ${editedText(draft.editedAt, now)}`}
    </span>
  );
}

/** `6 tasks · 2 features`, and how many need details. */
export function Facts({ count }: { readonly count: DraftCount }) {
  const bare = bareText(count.bare);
  return (
    <span>
      {count.tasks === 0
        ? "No tasks yet"
        : `${countText(count.tasks, "task")} · ${countText(count.features, "feature")}`}
      {bare !== undefined && (
        <>
          {" · "}
          <span className="ofs-drafts-warn">{bare}</span>
        </>
      )}
    </span>
  );
}
