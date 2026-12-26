import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import { ActionMenu, type MenuAction } from "./action-menu.tsx";
import { Button } from "./button.tsx";
import { LONG } from "./samples.ts";

const nothing = () => {};

const MOVES: readonly MenuAction[] = [
  { label: "Move to top", icon: "top", end: "+2", onAct: nothing },
  { label: "Move up", icon: "up", onAct: nothing },
  { label: "Move down", icon: "down", onAct: nothing },
  { label: "Move to end", icon: "bottom", onAct: nothing },
  { label: "Pause", icon: "pause", apart: true, onAct: nothing },
];

function Pressed({ actions }: { readonly actions: readonly MenuAction[] }) {
  const [at, open] = useHeld<HTMLElement | null>(null);
  return (
    <>
      <Button
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={({ currentTarget }) => open(currentTarget)}
      >
        Actions
      </Button>
      <ActionMenu
        open={at !== null}
        at={at}
        label="Move the task"
        actions={actions}
        onClose={() => open(null)}
      />
    </>
  );
}

const STATES: readonly BenchState[] = [
  { name: "few", draw: () => <Pressed actions={MOVES} /> },
  {
    name: "long text",
    draw: () => (
      <Pressed
        actions={[{ label: LONG, icon: "bin", end: "+1,234", onAct: nothing }]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "action-menu",
    title: "Menu of actions",
    order: 141,
    states: STATES,
    on: ["window"],
  },
];
