/** What was changed of a task beside its request and its criteria: each with what it was before. */
import type { QueuedTask } from "./queue-reads.ts";

type Was = NonNullable<QueuedTask["was"]>;

const LABELS = {
  title: "Title",
  after: "After",
  documents: "Documents",
  branch: "Branch",
  feature: "Feature",
  files: "Files",
  on: "Machine",
  note: "Note",
} satisfies Partial<Record<keyof Was, string>>;

function wordsOf(of: Was, field: keyof typeof LABELS): string {
  const names =
    field === "documents" ? of.documents?.map(({ name }) => name) : of[field];
  const text = Array.isArray(names) ? names.join(", ") : names;
  return text === undefined || text === null || text === "" ? "None" : text;
}

export function OtherChanges(props: {
  readonly task: QueuedTask;
  readonly was: Was;
}) {
  const { task, was } = props;
  const fields = (
    [
      "title",
      "after",
      "documents",
      "branch",
      "feature",
      "files",
      "on",
      "note",
    ] as const
  ).filter((field) => was[field] !== undefined);
  if (fields.length === 0) return null;
  return (
    <section className="ofs-task-changes">
      <h3>Also changed</h3>
      <dl>
        {fields.map((field) => (
          <div key={field}>
            <dt>{LABELS[field]}</dt>
            <dd data-changed="before">
              <span className="kit-spoken">Before: </span>
              {wordsOf(was, field)}
            </dd>
            <dd data-changed="now">
              <span className="kit-spoken">Now: </span>
              {wordsOf(task, field)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
