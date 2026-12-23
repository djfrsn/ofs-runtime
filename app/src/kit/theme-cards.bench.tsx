import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { type ThemeCard, ThemeCards } from "./theme-cards.tsx";

const CARDS: readonly ThemeCard[] = [
  {
    id: "default",
    name: "Default",
    note: "Quiet greys, black accent",
    preview: "own",
  },
  {
    id: "harbor",
    name: "Harbor",
    note: "Blue-grey surfaces, blue accent",
    preview: { theme: "harbor" },
  },
  {
    id: "solarized",
    name: "Solarized",
    note: "Solarized Light and Dark",
    preview: { theme: "solarized" },
  },
  {
    id: "custom",
    name: "Harvest",
    note: "Your file",
    preview: { file: "theme.css" },
  },
];

function Held(props: {
  readonly label: string;
  readonly cards: readonly ThemeCard[];
  readonly from: string;
}) {
  const [value, setValue] = useHeld(props.from);
  return (
    <ThemeCards
      label={props.label}
      cards={props.cards}
      value={value}
      onChange={setValue}
    />
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "The page's own chosen",
    draw: (surface) => (
      <Held label={`Colour theme, ${surface}`} cards={CARDS} from="default" />
    ),
  },
  {
    name: "A file of the person's chosen",
    draw: (surface) => (
      <Held label={`Theme of a file, ${surface}`} cards={CARDS} from="custom" />
    ),
  },
  {
    name: "Hover",
    force: "hover",
    draw: (surface) => (
      <Held label={`Theme, hover, ${surface}`} cards={CARDS} from="default" />
    ),
  },
  {
    name: "Focus",
    force: "focus",
    draw: (surface) => (
      <Held label={`Theme, focus, ${surface}`} cards={CARDS} from="default" />
    ),
  },
  {
    name: "One only",
    draw: (surface) => (
      <Held
        label={`One theme, ${surface}`}
        cards={CARDS.slice(0, 1)}
        from="default"
      />
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <Held
        label={`Long themes, ${surface}`}
        from="long"
        cards={[
          {
            id: "long",
            name: UNBROKEN,
            note: LONG,
            preview: { file: UNBROKEN },
          },
          {
            id: "off",
            name: LONG,
            note: UNBROKEN,
            preview: "own",
            off: LONG,
          },
        ]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "theme-cards", title: "Theme cards", states: STATES },
];
