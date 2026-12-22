/** Every colour token: a swatch, its name, its value now, and it on each surface it may sit on. */
import { useEffect, useRef, useState } from "react";
import { COLOUR_TOKENS } from "../../../src/app/server/colour-tokens.ts";
import type { Mode } from "../theme/mode.ts";
import {
  type ColourToken,
  NEVER_ALONE,
  PAIR_RULES,
  type PairUse,
} from "../theme/pairs.ts";
import { Section } from "./section.tsx";

interface Place {
  readonly use: PairUse;
  readonly surface: ColourToken;
}

/** Where a colour may sit. One that is never alone is shown on a card; an overlay is on nothing. */
function placesOf(name: ColourToken): Place[] {
  if (NEVER_ALONE.includes(name))
    return [{ use: "mark", surface: "surface-card" }];
  return PAIR_RULES.filter((rule) => rule.colours.includes(name)).flatMap(
    ({ use, on }) => on.map((surface) => ({ use, surface })),
  );
}

const groupOf = (name: ColourToken) => name.split("-")[0];

/** The first words of the tokens' names, in the order of the list. */
const GROUPS = [...new Set(COLOUR_TOKENS.map(groupOf))];

const colourOf = (name: ColourToken) => `var(--ofs-${name})`;

/** `#rrggbb` of what a browser gives for a colour; any other text as it is. */
export function asHex(computed: string): string {
  const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(computed)?.slice(1);
  if (channels === undefined) return computed;
  return `#${channels.map((c) => Number(c).toString(16).padStart(2, "0")).join("")}`;
}

function Swatch(props: { readonly name: ColourToken; readonly mode: Mode }) {
  const { name, mode } = props;
  const swatch = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState("");
  // Read as drawn, again when the reader or the system changes the mode.
  useEffect(() => {
    const read = () => {
      if (swatch.current !== null)
        setValue(asHex(getComputedStyle(swatch.current).backgroundColor));
    };
    read();
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    system.addEventListener("change", read);
    return () => system.removeEventListener("change", read);
  }, [mode]);
  return (
    <li className="bench-colour" data-token={name}>
      <span
        ref={swatch}
        className="bench-swatch"
        style={{ backgroundColor: colourOf(name) }}
      />
      <span className="bench-name">{name}</span>
      <span className="bench-value">{value}</span>
      <span className="bench-places">
        {placesOf(name).map(({ use, surface }) => (
          <span key={`${use} ${surface}`} className="bench-place">
            <span
              className="bench-surface"
              data-use={use}
              style={{
                backgroundColor: colourOf(surface),
                color: colourOf(name),
              }}
            >
              {use === "text" ? "Aa 12" : <span className="bench-mark" />}
            </span>
            <span className="bench-value">{surface}</span>
          </span>
        ))}
      </span>
    </li>
  );
}

export function Colours(props: { readonly mode: Mode }) {
  return (
    <Section title="Colours">
      <p>
        Each on the surfaces it may sit on: as text (Aa) or as a mark (a filled
        square).
      </p>
      {GROUPS.map((group) => (
        <div key={group}>
          <h3>{group}</h3>
          <ul className="bench-list">
            {COLOUR_TOKENS.filter((name) => groupOf(name) === group).map(
              (name) => (
                <Swatch key={name} name={name} mode={props.mode} />
              ),
            )}
          </ul>
        </div>
      ))}
    </Section>
  );
}
