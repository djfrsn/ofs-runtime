/**
 * The address names one event (`#/task/<id>/e-<event-id>`): once its row is drawn, show its kind
 * if it is hidden, scroll it to the middle of the window and give it focus. Once per address: a
 * reload that adds events never moves the reader back to it.
 */
import { useEffect, useRef } from "react";
import { type Kind, KINDS } from "./kinds.ts";

function kindNamed(name: string | undefined): Kind | null {
  return KINDS.find((chip) => chip.kind === name)?.kind ?? null;
}

export function useReveal(
  target: string | null,
  drawn: number,
  hidden: ReadonlySet<Kind>,
  show: (kind: Kind) => void,
): void {
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (target === null) {
      revealed.current = null;
      return;
    }
    if (revealed.current === target) return;
    const row = document.getElementById(target);
    if (row === null) return;
    const kind = kindNamed(row.dataset["kind"]);
    if (kind !== null && hidden.has(kind)) {
      show(kind);
      return;
    }
    revealed.current = target;
    row.scrollIntoView({ block: "center" });
    row.focus({ preventScroll: true });
  }, [target, drawn, hidden, show]);
}
