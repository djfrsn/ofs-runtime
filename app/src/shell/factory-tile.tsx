/**
 * The icon of a factory: a small tile with a figure that is its own, drawn from its id, so that two
 * factories are told apart before their names are read. At its corner is the mark of its state.
 */
import type { Health } from "./groups.ts";
import "./factory-tile.css";

/** How many hues a tile may have; decorative, so a factory's state is never told by one. */
const HUES = 6;

/**
 * What a figure is made of, as the design draws them: each petal around the middle of the tile, how
 * far from it, and how large the whole figure is drawn.
 */
const PETALS = [
  { kind: "wedge", reach: 2.94, scale: 1.161 },
  { kind: "square", reach: 3.18, scale: 1.052 },
  { kind: "bar", reach: 3.48, scale: 1.083 },
] as const;

/** A number from an id that is the same wherever it is drawn, and far apart for ids that are near. */
function numberOf(id: string): number {
  let sum = 2_166_136_261;
  for (const letter of id)
    sum = Math.imul(sum ^ letter.charCodeAt(0), 16_777_619);
  sum = Math.imul(sum ^ (sum >>> 15), 2_246_822_519);
  return (sum ^ (sum >>> 13)) >>> 0;
}

function Petal({ kind }: { readonly kind: (typeof PETALS)[number]["kind"] }) {
  if (kind === "square")
    return <rect x="-1.4" y="-1.4" width="2.8" height="2.8" rx="0.49" />;
  if (kind === "bar")
    return <rect x="-0.55" y="-1.62" width="1.09" height="3.25" rx="0.55" />;
  return <path d="M0 -1.74L1.65 1.22H-1.65z" />;
}

export function FactoryTile(props: {
  readonly id: string;
  readonly health: Health;
}) {
  const { id, health } = props;
  const seed = numberOf(id);
  const hue = 1 + (seed % HUES);
  const petal = PETALS[Math.floor(seed / 6) % PETALS.length] ?? PETALS[0];
  const count = 3 + (Math.floor(seed / 18) % 4);
  const turn = (Math.floor(seed / 72) % 6) * 15;
  const ring = Math.floor(seed / 432) % 2 === 1;
  const angles = Array.from(
    { length: count },
    (_, at) => turn + (at * 360) / count,
  );
  return (
    <span className="shell-tile" data-hue={hue}>
      <svg className="shell-tile-figure" viewBox="0 0 16 16" aria-hidden="true">
        <rect className="shell-tile-ground" width="16" height="16" rx="4" />
        <g transform={`translate(8 8) scale(${petal.scale})`}>
          {angles.map((angle) => (
            <g
              key={angle}
              transform={`rotate(${angle}) translate(0 -${petal.reach})`}
            >
              <Petal kind={petal.kind} />
            </g>
          ))}
          {ring ? (
            <circle className="shell-tile-ring" r="1.35" />
          ) : (
            <circle r="1.15" />
          )}
        </g>
      </svg>
      {health !== "unknown" && (
        <span className="shell-tile-dot" data-health={health} />
      )}
    </span>
  );
}
