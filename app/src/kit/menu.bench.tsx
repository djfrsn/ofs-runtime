import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Menu, type MenuChoice } from "./menu.tsx";
import { Badge, CountPill } from "./pill.tsx";
import { LONG } from "./samples.ts";

const FEW: readonly MenuChoice[] = [
  { value: "storefront", label: "storefront" },
  {
    value: "docs",
    label: "docs-site",
    end: <CountPill count={2} label="open gates" most={99} />,
  },
  {
    value: "release",
    label: "release-train",
    end: <Badge text="Unavailable" />,
  },
];

const LONG_TEXT: readonly MenuChoice[] = [
  { value: "a", label: LONG, detail: "a-1a2b3c4d" },
  { value: "b", label: LONG, detail: "b-5e6f7a8b" },
];

const MANY: readonly MenuChoice[] = Array.from({ length: 30 }, (_, at) => ({
  value: `f-${at}`,
  label: `factory-${at + 1}`,
}));

function Held(props: { readonly choices: readonly MenuChoice[] }) {
  const { choices } = props;
  const [value, choose] = useHeld(choices[0]?.value ?? "");
  const now = choices.find((choice) => choice.value === value)?.label;
  return (
    <Menu
      trigger={<Button>{now ?? "None"}</Button>}
      label="Factory"
      choices={choices}
      value={value}
      onChoose={choose}
    />
  );
}

const MENU_STATES: readonly BenchState[] = [
  { name: "few", draw: () => <Held choices={FEW} /> },
  { name: "many", draw: () => <Held choices={MANY} /> },
  { name: "long text", draw: () => <Held choices={LONG_TEXT} /> },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "menu",
    title: "Menu",
    order: 140,
    states: MENU_STATES,
    on: ["window", "sidebar"],
  },
];
