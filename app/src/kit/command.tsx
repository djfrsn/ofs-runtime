/** A command a person runs in their own terminal, with a button that copies it. */
import { useEffect, useState } from "react";
import { Button } from "./button.tsx";
import "./command.css";
import { Swap } from "./swap.tsx";

/** How long the button says what came of a click. Not a motion: reduced motion leaves it. */
const SAID_FOR_MS = 2000;

type Said = "rest" | "copied" | "refused";

/** What came of a click, and of which command: of one that came since it says nothing. */
interface LastClick {
  readonly command: string;
  readonly said: Said;
}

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

/** Copies the text at a call, and what came of the last call, for as long as it is said. */
export function useCopy(text: string): readonly [Said, () => void] {
  // A new object for each click, so a second one starts the time again.
  const [last, setLast] = useState<LastClick | null>(null);
  useEffect(() => {
    if (last === null) return;
    const timer = setTimeout(() => setLast(null), SAID_FOR_MS);
    return () => clearTimeout(timer);
  }, [last]);

  const copy = async () => {
    try {
      // Refused where the browser or the reader does not allow it.
      await navigator.clipboard.writeText(text);
      setLast({ command: text, said: "copied" });
    } catch {
      setLast({ command: text, said: "refused" });
    }
  };
  return [
    last?.command === text ? last.said : "rest",
    () => void copy(),
  ] as const;
}

export function Command(props: {
  readonly command: string;
  /** `quiet` is the lower block of a form that the page cannot send itself. */
  readonly look?: "quiet";
  /** Holds what the button says, for the workbench. */
  readonly said?: Said;
}) {
  const { command } = props;
  const [came, copy] = useCopy(command);
  const said = props.said ?? came;
  return (
    <div className="kit-command" data-look={props.look}>
      <div className="kit-command-copy">
        <Button dense onClick={copy}>
          <Swap shown={said} choices={SAYS} />
        </Button>
      </div>
      <code className="kit-command-text">{command}</code>
      <span role="status" className="kit-spoken">
        {SPOKEN[said]}
      </span>
    </div>
  );
}
