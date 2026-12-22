import { Icon } from "./icon.tsx";
import { addressOf, type Place } from "./place.ts";
import "./hidden.css";
import "./link.css";

/**
 * A link outside, which opens in a new tab that cannot reach back to this page, or to a place in
 * the control room. An address that is not followed (`place.ts`) leaves the text without a link.
 */
export function Link(props: { readonly text: string; readonly to: Place }) {
  const { text, to } = props;
  const address = addressOf(to);
  const written = to.kind === "outside" ? to.url : to.path;
  const words = <span className="ofs-link-text">{text.trim() || written}</span>;
  if (address === undefined)
    return <span className="ofs-unlinked">{words}</span>;
  if (to.kind === "inside")
    return (
      <a className="ofs-link" href={address} title={text}>
        {words}
      </a>
    );
  return (
    <a
      className="ofs-link"
      href={address}
      title={address}
      target="_blank"
      rel="noopener noreferrer"
    >
      {words}
      <Icon name="outside" />
      <span className="ofs-hidden">(opens in a new tab)</span>
    </a>
  );
}
