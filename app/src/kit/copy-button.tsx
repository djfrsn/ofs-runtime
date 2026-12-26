/** The button that copies something which stands beside it, and says for a moment that it did. */
import { Button } from "./button.tsx";
import { useCopy } from "./command.tsx";
import { Swap } from "./swap.tsx";

const COPY = [
  { id: "rest", label: "Copy" },
  { id: "copied", label: "Copied" },
  { id: "refused", label: "Not copied" },
];

export function CopyButton(props: {
  /** What is copied, whole. */
  readonly text: string;
  /** What it is, for who does not see where the button stands: `the commit's id`. */
  readonly of: string;
}) {
  const [said, copy] = useCopy(props.text);
  const spoken = {
    rest: "",
    copied: "Copied",
    refused: `Not copied. Select ${props.of} and copy it by hand.`,
  };
  return (
    <>
      <Button look="link" onClick={copy}>
        <Swap shown={said} choices={COPY} />
        <span className="kit-spoken"> {props.of}</span>
      </Button>
      <span role="status" className="kit-spoken">
        {spoken[said]}
      </span>
    </>
  );
}
