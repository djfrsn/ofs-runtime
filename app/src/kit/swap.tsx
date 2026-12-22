/** Several labels in one place, one of them shown, so that changing it moves nothing. */
import type { ReactNode } from "react";
import "./kit.css";

interface Choice {
  readonly id: string;
  readonly label: ReactNode;
}

export function Swap(props: {
  readonly shown: string;
  readonly choices: readonly Choice[];
}) {
  return (
    <span className="kit-swap">
      {props.choices.map(({ id, label }) => (
        <span key={id} aria-hidden={id !== props.shown}>
          {label}
        </span>
      ))}
    </span>
  );
}
