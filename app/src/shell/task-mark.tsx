/** The marks of the design: what waits is a square, what runs a dot, what failed a cross. */
export type Mark = "waiting" | "running" | "failed" | "done" | "idle";

export function TaskMark({ kind }: { readonly kind: Mark }) {
  if (kind !== "failed")
    return <span className="shell-mark" data-kind={kind} />;
  return (
    <svg
      className="shell-mark"
      data-kind={kind}
      viewBox="0 0 8 8"
      aria-hidden="true"
    >
      <path d="M2 2l4 4M6 2 2 6" />
    </svg>
  );
}
