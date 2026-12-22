/**
 * Text an agent wrote, as Markdown (docs/design/ui-transition.md, 11.2): no raw HTML, no image,
 * and only an `http:` or `https:` address becomes a link, which opens in a new tab and shows its
 * address.
 */
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";

const webAddress = (url: string) => (/^https?:\/\//i.test(url) ? url : "");

function Link(props: {
  readonly href?: string | undefined;
  readonly children?: ReactNode;
}) {
  if (!props.href) return <span>{props.children}</span>;
  return (
    <a
      href={props.href}
      title={props.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {props.children}
    </a>
  );
}

const COMPONENTS = { a: Link };
const LEFT_OUT = ["img"];

export function Markdown(props: { readonly text: string }) {
  return (
    <ReactMarkdown
      components={COMPONENTS}
      disallowedElements={LEFT_OUT}
      urlTransform={webAddress}
    >
      {props.text}
    </ReactMarkdown>
  );
}
