/** What is new in a draft since a person last marked it as seen, in a word. */
import { numberText } from "../kit/format.ts";
import { NEWS_WORDS } from "./draft-model.ts";
import "./drafts.css";

export type News = keyof typeof NEWS_WORDS;

/** With a count, `2 new`; alone, `New`. */
export const NewsPill = (props: {
  readonly of: News;
  readonly count?: number;
}) => (
  <span className="ofs-drafts-news" data-news={props.of}>
    {props.count === undefined
      ? NEWS_WORDS[props.of]
      : `${numberText(props.count)} ${props.of}`}
  </span>
);
