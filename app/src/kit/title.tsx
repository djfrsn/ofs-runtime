/**
 * What a task is called, the same wherever one is listed: its title, and under it the ticket, an
 * identifier. Without a ticket there is no second line. What stands in for a title that is not
 * written yet is set lighter than one. A title without room is cut, and whole while the pointer or
 * the focus is on it.
 */
import type { ReactElement, ReactNode, Ref } from "react";
import "./title.css";
import { Tooltip } from "./tooltip.tsx";

export interface Titled {
  readonly text: string;
  /** Its ticket; absent for a task that has none. */
  readonly ticket?: string | undefined;
  /** The text is no title: the first line of the request, until there is one. */
  readonly standIn?: boolean | undefined;
}

/**
 * What is said of a text that stands in: in the tooltip of its control, which describes the control
 * while the pointer or the focus is on it. No list has it in the text of its rows, where who hears
 * the page would be told it with every task.
 */
export const STANDS_IN = "No title yet: this is from its request";

/** Whether some of a text is not seen: at its side in one line, or at its foot under the last. */
export const isCut = (text: Element) =>
  text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight;

/** The title over its ticket. */
export const TitleWords = (props: {
  readonly of: Titled;
  readonly ref?: Ref<HTMLSpanElement>;
  /** After the title, for who hears the page. */
  readonly spoken?: ReactNode;
}) => {
  const { text, ticket, standIn = false } = props.of;
  return (
    <span className="ofs-title">
      <span
        ref={props.ref}
        className="ofs-title-text"
        data-stand-in={standIn || undefined}
      >
        {text}
        {props.spoken}
      </span>
      {ticket !== undefined && (
        <>
          {" "}
          <code className="ofs-title-ticket">{ticket}</code>
        </>
      )}
    </span>
  );
};

/** Says the title whole beside a control that holds its `TitleWords`, where those are cut. */
export const WholeTitle = (props: {
  readonly of: Titled;
  readonly children: ReactElement;
}) => {
  const { text, standIn = false } = props.of;
  return (
    <Tooltip
      text={standIn ? `${text}\n${STANDS_IN}` : text}
      when={(control) => {
        const words = control.querySelector(".ofs-title-text");
        return standIn || (words !== null && isCut(words));
      }}
    >
      {props.children}
    </Tooltip>
  );
};

/** The way to a task by its title. `children` places the words among what else the link holds. */
export const TitleLink = (props: {
  readonly of: Titled;
  readonly href: string | undefined;
  readonly className: string;
  readonly spoken?: ReactNode;
  readonly onClick?: (event: { stopPropagation: () => void }) => void;
  readonly children?: (words: ReactNode) => ReactNode;
}) => {
  const { of, href, className, spoken, onClick, children } = props;
  const words = <TitleWords of={of} spoken={spoken} />;
  return (
    <WholeTitle of={of}>
      <a className={className} href={href} onClick={onClick}>
        {children === undefined ? words : children(words)}
      </a>
    </WholeTitle>
  );
};
