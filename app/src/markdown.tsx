/**
 * Text an agent wrote, as Markdown (docs/ui.md, "Text an agent wrote"): no raw HTML, no image,
 * and only an `http:` or `https:` address becomes a link, which opens in a new tab and shows its
 * address.
 */
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";

const webAddress = (url: string) => (/^https?:\/\//i.test(url) ? url : "");
const secureAddress = (url: string) => (/^https:\/\//i.test(url) ? url : "");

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
/** Those of a pull request's description begin at the second level, by custom. */
const OF_PULL = under(1);

/** What a line of text may have in it; of everything else only the words are kept. */
const IN_LINE = ["code", "em", "strong"];

/**
 * One line of such a text, in the line it stands in: no paragraph, no mark of a list and no link,
 * so it may be the name of something a person presses.
 */
export const MarkdownLine = ({ text }: { readonly text: string }) => (
  <ReactMarkdown allowedElements={IN_LINE} unwrapDisallowed>
    {text}
  </ReactMarkdown>
);

export function Markdown(props: {
  readonly text: string;
  /** In a card with a heading of its own: the text's headings are under it. */
  readonly inCard?: boolean;
  /**
   * The description of a pull request, in its card: it came from outside this machine, so only an
   * `https:` address in it becomes a link.
   */
  readonly ofPull?: boolean;
}) {
  return (
    <ReactMarkdown
      components={props.ofPull ? OF_PULL : props.inCard ? IN_CARD : COMPONENTS}
      disallowedElements={LEFT_OUT}
      urlTransform={props.ofPull ? secureAddress : webAddress}
    >
      {props.text}
    </ReactMarkdown>
  );
}
