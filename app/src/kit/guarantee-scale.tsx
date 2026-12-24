/**
 * Three numbers of one promise on a line: what it was before, what it may be, and what it is now.
 * A picture of what the words beside it say, so it is hidden from a screen reader.
 */
import "./guarantee-scale.css";

interface ScaleMark {
  readonly value: number;
  /** The number with its unit, as the words have it. */
  readonly text: string;
}

export interface ScaleMarks {
  /** What the number is held against, in one word. */
  readonly bound: string;
  readonly before?: ScaleMark | undefined;
  readonly limit: ScaleMark;
  readonly now: ScaleMark;
}

/** Where the numbers begin and end on the line, in hundredths of it: room for their words. */
const FROM = 15;
const ROOM = 60;
/** A number past the limit on the high side stands towards the end of the line. */
const SHIFT = 10;

interface Places {
  readonly limit: number;
  readonly now: number;
  /** The number now is past the limit on the high side. */
  readonly over: boolean;
  readonly before?: number;
  readonly above?: boolean;
}

/** Where each number stands, in hundredths of the line, with the smallest of them on the left. */
export function placesOf({
  before,
  limit,
  now,
}: Pick<ScaleMarks, "before" | "limit" | "now">): Places {
  const values = [limit.value, now.value, before?.value ?? limit.value];
  const least = Math.min(...values);
  const wide = Math.max(...values) - least;
  const over = now.value > limit.value;
  const at = (value: number) =>
    FROM +
    (over ? SHIFT : 0) +
    (wide === 0 ? 0 : ((value - least) / wide) * ROOM);
  const places = { limit: at(limit.value), now: at(now.value), over };
  if (before === undefined) return places;
  const was = at(before.value);
  // Under the line it would run into the number now: it stands over it, away from the limit.
  const above = Math.abs(was - places.now) < Math.abs(was - places.limit);
  return { ...places, before: was, above };
}

const left = (place: number) => ({ insetInlineStart: `${place}%` });

/** Words of more letters would pass the end of the line, were they over the middle of their mark. */
const MOST = 9;

/** The words of a mark: in its middle, or from the end of the line it is near when they are long. */
function Label(props: {
  readonly part: "before" | "limit" | "now";
  readonly place: number;
  readonly above?: boolean | undefined;
  readonly word: string;
  readonly text: string;
}) {
  const { part, place, above, word, text } = props;
  const end =
    text.length <= MOST
      ? undefined
      : place <= FROM + SHIFT
        ? "start"
        : place >= FROM + ROOM
          ? "end"
          : undefined;
  return (
    <span
      data-part={part}
      data-above={above}
      data-end={end}
      style={end === undefined ? left(place) : undefined}
    >
      {word} {text}
    </span>
  );
}

export function GuaranteeScale({ marks }: { readonly marks: ScaleMarks }) {
  const { limit, now, before, above, over } = placesOf(marks);
  const from = before ?? limit;
  return (
    <div className="ofs-guarantee-scale" aria-hidden="true">
      <i data-part="line" />
      <i
        data-part="past"
        data-side={over ? "over" : "under"}
        style={over ? left(limit) : { inlineSize: `${limit}%` }}
      />
      <i
        data-part="way"
        style={{
          ...left(Math.min(from, now)),
          inlineSize: `${Math.abs(now - from)}%`,
        }}
      />
      {before !== undefined && <i data-part="before" style={left(before)} />}
      <i data-part="limit" style={left(limit)} />
      <i data-part="now" style={left(now)} />
      {before !== undefined && marks.before !== undefined && (
        <Label
          part="before"
          place={before}
          above={above}
          word="Before"
          text={marks.before.text}
        />
      )}
      <Label
        part="limit"
        place={limit}
        word={marks.bound}
        text={marks.limit.text}
      />
      <Label part="now" place={now} word="Now" text={marks.now.text} />
    </div>
  );
}
