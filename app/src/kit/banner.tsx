/** One line in a card that says what stops the thing the card is of, and leads to where it is put right. */
import "./banner.css";
import { Icon } from "./icon.tsx";
import { addressOf, type Place } from "./place.ts";

/**
 * `fix` is for something of this machine to put right, `fail` for something that is wrong. Without
 * `link` the whole banner is the link; with it, only those words at its end are.
 */
export function Banner(props: {
  readonly tone: "fix" | "fail";
  readonly text: string;
  readonly detail: string;
  readonly to: Place;
  readonly link?: string;
}) {
  const { tone, text, detail, to, link } = props;
  const words = (
    <>
      <Icon name={tone === "fix" ? "warning" : "close"} />
      <span className="ofs-banner-words">
        <span className="ofs-banner-text">{text}</span> · {detail}
      </span>
    </>
  );
  if (link === undefined)
    return (
      <a className="ofs-banner" data-tone={tone} href={addressOf(to)}>
        {words}
        <span className="ofs-banner-next">
          <Icon name="next" />
        </span>
      </a>
    );
  return (
    <div className="ofs-banner" data-tone={tone}>
      {words}
      <a className="ofs-banner-link" href={addressOf(to)}>
        {link}
      </a>
    </div>
  );
}
