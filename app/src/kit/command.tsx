/** A command a person runs in their own terminal, with a button that copies it. */
import { useEffect, useState } from "react";
import { Button } from "./button.tsx";
import "./command.css";
import { Swap } from "./swap.tsx";

/** How long the button says what came of a click. Not a motion: reduced motion leaves it. */
const SAID_FOR_MS = 2000;

type Said = "rest" | "copied" | "refused";

const SAYS = [
  {
    id: "rest",
    label: (
      <span>
        Copy<span className="kit-spoken"> the command</span>
      </span>
    ),
  },
  { id: "copied", label: "Copied" },
  { id: "refused", label: "Not copied" },
];

const SPOKEN = {
  rest: "",
  copied: "Copied",
  refused: "Not copied. Select the command and copy it by hand.",
} satisfies Record<Said, string>;

export function Command(props: {
  readonly command: string;
  /** Holds what the button says, for the workbench. */
  readonly said?: Said;
}) {
  const { command } = props;
  // A new object for each click, so a second one starts the time again.
  const [last, setLast] = useState<{ readonly said: Said }>({ said: "rest" });
  useEffect(() => {
    if (last.said === "rest") return;
    const timer = setTimeout(() => setLast({ said: "rest" }), SAID_FOR_MS);
    return () => clearTimeout(timer);
  }, [last]);

  const copy = async () => {
    try {
      // Refused where the browser or the reader does not allow it.
      await navigator.clipboard.writeText(command);
      setLast({ said: "copied" });
    } catch {
      setLast({ said: "refused" });
    }
  };
  const said = props.said ?? last.said;
  return (
    <div className="kit-command">
      <code className="kit-command-text">{command}</code>
      <Button dense onClick={() => void copy()}>
        <Swap shown={said} choices={SAYS} />
      </Button>
      <span role="status" className="kit-spoken">
        {SPOKEN[said]}
      </span>
    </div>
  );
}
