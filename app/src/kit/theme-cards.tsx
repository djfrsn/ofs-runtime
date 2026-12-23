/**
 * The colour themes to choose from, as cards: one is chosen. A theme the page has is drawn small,
 * in light and in dark, in its own colours; a theme that is a file of the person's is shown by
 * its name. One that cannot be chosen is drawn at its place, off, and its tooltip says why.
 */
import { type ReactNode, useId } from "react";
import { Icon } from "./icon.tsx";
import "./theme-cards.css";
import { Tooltip } from "./tooltip.tsx";

export interface ThemeCard {
  readonly id: string;
  readonly name: string;
  /** What it looks like, or where it comes from. */
  readonly note: string;
  /**
   * `own`: the default theme, drawn. `theme`: the built-in theme of that `data-theme`, drawn in
   * its colours. `file`: no drawing, and these words in its place.
   */
  readonly preview:
    | "own"
    | { readonly theme: string }
    | { readonly file: string };
  /** Why it cannot be chosen, as its tooltip. */
  readonly off?: string;
}

const Half = (props: {
  readonly mode: "light" | "dark";
  /** The built-in theme whose colours the half takes; the default's without one. */
  readonly theme: string | undefined;
}) => (
  <span
    className="ofs-theme-half"
    data-mode={props.mode}
    data-theme={props.theme}
  >
    <span className="ofs-theme-sample">
      <span className="ofs-theme-sample-line">
        Aa
        <span className="ofs-theme-bar" />
      </span>
      <span className="ofs-theme-sample-line">
        <span className="ofs-theme-pill" />
        <span className="ofs-theme-bar" data-short />
      </span>
    </span>
  </span>
);

function Preview({ preview }: { readonly preview: ThemeCard["preview"] }) {
  if (preview === "own" || "theme" in preview) {
    const theme = preview === "own" ? undefined : preview.theme;
    return (
      <span className="ofs-theme-preview" aria-hidden="true">
        <Half mode="light" theme={theme} />
        <Half mode="dark" theme={theme} />
      </span>
    );
  }
  return (
    <span className="ofs-theme-preview" data-look="file" aria-hidden="true">
      <Icon name="file" size="small" />
      <span className="ofs-theme-file">{preview.file}</span>
    </span>
  );
}

export function ThemeCards(props: {
  /** What is chosen: the accessible name of the group. */
  readonly label: string;
  readonly cards: readonly ThemeCard[];
  readonly value: string;
  readonly onChange: (id: string) => void;
}) {
  const { label, cards, value, onChange } = props;
  const name = useId();
  return (
    <fieldset className="ofs-themes">
      <legend className="kit-spoken">{label}</legend>
      {cards.map((card) => {
        const off = card.off !== undefined;
        const drawn: ReactNode = (
          <label
            key={card.id}
            className="kit-ringed ofs-theme"
            data-off={off || undefined}
          >
            <input
              type="radio"
              className="ofs-theme-radio"
              name={name}
              value={card.id}
              checked={card.id === value}
              aria-disabled={off || undefined}
              onChange={() => {
                if (!off) onChange(card.id);
              }}
            />
            <Preview preview={card.preview} />
            <span className="ofs-theme-words">
              <span className="ofs-theme-name">{card.name}</span>
              <span className="ofs-theme-note">{card.note}</span>
              {off && <span className="kit-spoken">: {card.off}</span>}
            </span>
          </label>
        );
        return card.off === undefined ? (
          drawn
        ) : (
          <Tooltip key={card.id} text={card.off}>
            {drawn}
          </Tooltip>
        );
      })}
    </fieldset>
  );
}
