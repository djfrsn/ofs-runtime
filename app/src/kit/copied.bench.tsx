import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Copied, useCopied } from "./copied.tsx";
import { LONG } from "./samples.ts";

function Copies(props: { readonly text: string; readonly next: string }) {
  const { came, copy, close } = useCopied();
  return (
    <>
      <Button
        onClick={({ currentTarget }) => copy({ at: currentTarget, ...props })}
      >
        Copy a prompt
      </Button>
      <Copied came={came} onClose={close} />
    </>
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "short text",
    draw: () => (
      <Copies
        text="Plan work as a draft. What I want to build:"
        next="Paste it to your agent, then add what you want to build"
      />
    ),
  },
  { name: "long text", draw: () => <Copies text={LONG} next={LONG} /> },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "copied",
    title: "Prompt copied",
    order: 142,
    states: STATES,
    on: ["window"],
  },
];
