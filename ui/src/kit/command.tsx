/**
 * A shell command a person runs in their own terminal, in monospace, with a copy button. The
 * button is a real button: Tab reaches it, Enter or Space copies. A long command wraps at its
 * spaces; a word is broken only when it alone is wider than the box (a long path). Without clipboard permission it
 * selects the text instead, so the person can copy it themselves.
 */
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons.tsx";

type CopyState = "idle" | "copied" | "selected";

const RESET_MS = 1800;

function selectText(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

async function copy(text: string, element: HTMLElement): Promise<CopyState> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    selectText(element);
    return "selected";
  }
}

const BUTTON_TEXT = {
  idle: "Copy",
  copied: "Copied",
  selected: "Select and copy",
} satisfies { readonly [S in CopyState]: string };

export function CommandBox(props: {
  readonly command: string;
  /** What the copy button says it copies, when the command alone does not say enough. */
  readonly label?: string;
}) {
  const textRef = useRef<HTMLElement>(null);
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), RESET_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const onCopy = () => {
    const element = textRef.current;
    if (element === null) return;
    void copy(props.command, element).then(setState);
  };

  return (
    <div
      data-slot="command"
      className="prompt-before mt-xs flex max-w-full items-center gap-sm rounded-command frame border-line bg-command py-2xs pr-2xs pl-md"
    >
      <code
        ref={textRef}
        data-slot="command-text"
        className="min-w-0 flex-1 select-all wrap-anywhere font-mono text-sm"
      >
        {props.command}
      </code>
      <button
        type="button"
        data-slot="command-copy"
        data-state={state}
        title="Copy the command"
        aria-label={`Copy: ${props.label ?? props.command}`}
        onClick={onCopy}
        className="focus-ring inline-flex flex-none cursor-pointer items-center gap-2xs rounded-button frame-button border-line-strong bg-button p-button text-sm text-ink hover:bg-page data-[state=copied]:border-ink-2"
      >
        <Icon name={state === "copied" ? "check" : "copy"} />
        <span aria-live="polite">{BUTTON_TEXT[state]}</span>
      </button>
    </div>
  );
}
