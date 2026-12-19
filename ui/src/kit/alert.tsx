/**
 * ErrorBox: something failed (a request, a parse), said in words, announced to a screen reader.
 * Callout: something the person should know before reading on (no runtime process is running).
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { Icon } from "./icons.tsx";

export function ErrorBox(props: {
  readonly title?: string;
  readonly message: string;
}) {
  return (
    <div
      role="alert"
      data-slot="error"
      className="rule-l mt-sm flex items-start gap-sm rounded-alert border-hair border-line-strong border-l-ink bg-surface px-md py-sm"
    >
      <Icon name="error" />
      <div className="min-w-0">
        {props.title === undefined ? null : (
          <p data-slot="error-title" className="m-0 font-semibold">
            {props.title}
          </p>
        )}
        <p data-slot="error-message" className="m-0 break-words">
          {props.message}
        </p>
      </div>
    </div>
  );
}

export function Callout(props: {
  readonly tone?: "plain" | "attention";
  readonly children: ReactNode;
}) {
  const attention = props.tone === "attention";
  return (
    <div
      data-slot="callout"
      data-tone={props.tone ?? "plain"}
      className={cx(
        "rule-l mb-sm rounded-alert border-hair bg-surface px-md py-md",
        attention
          ? "border-accent-line border-l-accent"
          : "border-line-strong border-l-ink-2",
      )}
    >
      {props.children}
    </div>
  );
}
