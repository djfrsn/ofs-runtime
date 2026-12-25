import {
  type BenchState,
  useHeld,
  useStage,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { type CommandGroup, CommandList } from "./command-list.tsx";
import { LONG } from "./samples.ts";

const PAGES: CommandGroup = {
  title: "Pages",
  choices: [
    { id: "inbox", label: "Inbox", icon: "inbox" },
    { id: "tasks", label: "Tasks", icon: "tasks" },
  ],
};

const LONG_TEXT: CommandGroup = {
  title: "Factories",
  choices: [{ id: "long", label: LONG, icon: "factory" }],
};

const WORDS = { title: "Search", placeholder: "Go to a page or a factory" };

function Opens() {
  const [open, setOpen] = useHeld(false);
  const [chosen, choose] = useHeld("nothing yet");
  return (
    <>
      <Button onClick={() => setOpen(true)}>Search</Button> Chosen: {chosen}
      <CommandList
        {...WORDS}
        open={open}
        onOpenChange={setOpen}
        groups={[PAGES]}
        onChoose={choose}
      />
    </>
  );
}

/** Held open in a box of its own; what is chosen there goes nowhere. */
function Staged(props: { readonly groups: readonly CommandGroup[] }) {
  const stage = useStage();
  return (
    <div ref={stage} className="bench-stage" data-size="large">
      <CommandList
        {...WORDS}
        open
        onOpenChange={() => undefined}
        groups={props.groups}
        onChoose={() => undefined}
        stage={stage}
      />
    </div>
  );
}

const COMMAND_LIST_STATES: readonly BenchState[] = [
  { name: "closed", draw: () => <Opens /> },
  {
    name: "open, long text",
    draw: () => <Staged groups={[PAGES, LONG_TEXT]} />,
  },
  { name: "open, nothing found", draw: () => <Staged groups={[]} /> },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "command-list",
    title: "Command list",
    order: 150,
    states: COMMAND_LIST_STATES,
    on: ["window"],
  },
];
