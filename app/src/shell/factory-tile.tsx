/**
 * The icon of a factory: a small tile with a figure that is its own, drawn from its id, so that two
 * factories are told apart before their names are read. At its corner is the mark of its state.
 */
import type { Health } from "./groups.ts";
import "./factory-tile.css";

/** The hues a tile may have; decorative, so a factory's state is never told by one. */
const HUES = ["triage", "spec", "implement", "security"] as const;

/** What a figure is made of, each drawn around the middle of the tile. */
const PETALS = ["dot", "square", "bar", "wedge"] as const;

/** A number from an id that is the same wherever it is drawn. */
function numberOf(id: string): number {
  let sum = 7;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) % 104_729;
  return sum;
}

function Petal({ kind }: { readonly kind: (typeof PETALS)[number] }) {
  if (kind === "dot") return <circle r="1.3" />;
  if (kind === "square")
    return <rect x="-1.4" y="-1.4" width="2.8" height="2.8" rx="0.5" />;
  if (kind === "bar")
    return <rect x="-0.6" y="-1.7" width="1.2" height="3.4" rx="0.6" />;
  return <path d="M0-1.9 1.8 1.3h-3.6z" />;
}

export function FactoryTile(props: {
  readonly id: string;
  readonly health: Health;
}) {
  const { id, health } = props;
  const seed = numberOf(id);
  const hue = HUES[seed % HUES.length];
  const petal = PETALS[Math.floor(seed / 4) % PETALS.length] ?? "dot";
  const count = 3 + (Math.floor(seed / 16) % 4);
  const turn = (Math.floor(seed / 64) % 6) * 15;
  const angles = Array.from(
    { length: count },
    (_, at) => turn + (at * 360) / count,
  );
  return (
    <span className="shell-tile" data-hue={hue}>
      <svg className="shell-tile-figure" viewBox="0 0 16 16" aria-hidden="true">
        <rect className="shell-tile-ground" width="16" height="16" rx="4" />
        <g transform="translate(8 8)">
          {angles.map((angle) => (
            <g key={angle} transform={`rotate(${angle}) translate(0 -3.3)`}>
              <Petal kind={petal} />
            </g>
          ))}
          <circle r="1.1" />
        </g>
      </svg>
      {health !== "unknown" && (
        <span className="shell-tile-dot" data-health={health} />
      )}
    </span>
  );
}
