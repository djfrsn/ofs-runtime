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

/** A heading of the text, that many levels deeper, so the page keeps one first heading. */
const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

const deeper = (level: number, under: number) => {
  const Heading = HEADINGS[level + under - 1] ?? "h6";
  return (props: { readonly children?: ReactNode }) => (
    <Heading>{props.children}</Heading>
  );
};

const under = (levels: number) => ({
  ...COMPONENTS,
  h1: deeper(1, levels),
  h2: deeper(2, levels),
  h3: deeper(3, levels),
  h4: deeper(4, levels),
  h5: deeper(5, levels),
});

/** The headings of a text in a card are under the card's own, which is of the second level. */
const IN_CARD = under(2);

export function Markdown(props: {
  readonly text: string;
  /** In a card with a heading of its own: the text's headings are under it. */
  readonly inCard?: boolean;
}) {
  return (
    <ReactMarkdown
      components={props.inCard ? IN_CARD : COMPONENTS}
      disallowedElements={LEFT_OUT}
      urlTransform={webAddress}
    >
      {props.text}
    </ReactMarkdown>
  );
}
