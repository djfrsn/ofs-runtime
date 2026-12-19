/** An empty view or list: what is missing, the commands that fix it, and anything else under the text. */
import type { ReactNode } from "react";
import { CommandBox } from "./command.tsx";

export function EmptyState(props: {
  readonly title: string;
  readonly text: string;
  readonly commands?: readonly string[];
  /** The heading level: 1 when the empty state is the whole view. */
  readonly level?: 1 | 2;
  /** Shown under the text and the commands: a link, a note. */
  readonly children?: ReactNode;
}) {
  const titleClass = "m-0 mb-xs text-md";
  return (
    <section
      data-slot="empty"
      className="mt-sm max-w-160 rounded-empty frame-empty border-line-strong bg-surface px-xl py-lg"
    >
      {props.level === 1 ? (
        <h1 data-slot="empty-title" className={titleClass}>
          {props.title}
        </h1>
      ) : (
        <h2 data-slot="empty-title" className={titleClass}>
          {props.title}
        </h2>
      )}
      <p data-slot="empty-text" className="m-0 mb-sm text-ink-2">
        {props.text}
      </p>
      {(props.commands ?? []).map((command) => (
        <CommandBox key={command} command={command} />
      ))}
      {props.children}
    </section>
  );
}
