/** One box per motion token. A click plays it; under reduced motion the box is at its end at once. */
import { useState } from "react";
import { Section, tokenValue } from "./section.tsx";

const slide = (duration: string) =>
  `bench-slide var(--ofs-${duration}) var(--ofs-ease) both`;

/** The value of a motion token; the build writes 120ms as .12s, and here it is 120ms again. */
const motionValue = (token: string) =>
  tokenValue(token).replace(
    /^([\d.]+)s$/,
    (_, seconds: string) => `${Math.round(Number(seconds) * 1000)}ms`,
  );

const PLAYS = [
  { token: "duration-hover", animation: slide("duration-hover") },
  { token: "duration-popup", animation: slide("duration-popup") },
  { token: "duration-panel", animation: slide("duration-panel") },
  { token: "duration-view", animation: slide("duration-view") },
  // The curve by itself, slowly enough to see.
  { token: "ease", animation: slide("duration-pulse") },
];

function Play(props: { readonly token: string; readonly animation: string }) {
  const { token, animation } = props;
  const [plays, setPlays] = useState(0);
  return (
    <li data-token={token}>
      <button
        type="button"
        aria-label={`Play ${token}`}
        className="bench-track"
        onClick={() => setPlays(plays + 1)}
      >
        {/* A new element for each click, so the animation starts again. */}
        <span
          key={plays}
          className="bench-runner"
          style={{ animation: plays === 0 ? "none" : animation }}
        />
      </button>
      <span className="bench-name">{token}</span>
      <span className="bench-value">{motionValue(token)}</span>
    </li>
  );
}

function Pulse() {
  const [live, setLive] = useState(false);
  return (
    <li data-token="animation-pulse">
      <button
        type="button"
        aria-label="Play animation-pulse"
        aria-pressed={live}
        className="bench-track"
        onClick={() => setLive(!live)}
      >
        <span
          className="bench-runner"
          style={{ animation: live ? "var(--ofs-animation-pulse)" : "none" }}
        />
      </button>
      <span className="bench-name">animation-pulse</span>
      <span className="bench-value">
        {motionValue("duration-pulse")}, {motionValue("ease-pulse")}, until it
        is clicked again
      </span>
    </li>
  );
}

export function Motion() {
  return (
    <Section title="Motion">
      <p>Click a box to play it.</p>
      <ul className="bench-list bench-scale">
        {PLAYS.map((play) => (
          <Play key={play.token} {...play} />
        ))}
        <Pulse />
      </ul>
    </Section>
  );
}
