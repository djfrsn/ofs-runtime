import "./icon.css";

/** Each drawn on a grid of 12, with the line of the text beside it. */
const PATHS = {
  up: "M6 10V2M2.5 5.5 6 2l3.5 3.5",
  down: "M6 2v8M2.5 6.5 6 10l3.5-3.5",
  level: "M2 6h8",
  outside: "M4 2h6v6M10 2 2 10",
  previous: "M7.5 2.5 4 6l3.5 3.5",
  next: "M4.5 2.5 8 6 4.5 9.5",
};

export type IconName = keyof typeof PATHS;

/** A small sign beside words that say the same, so it is hidden from a screen reader. */
export function Icon(props: { readonly name: IconName }) {
  return (
    <svg className="ofs-icon" viewBox="0 0 12 12" aria-hidden="true">
      <path d={PATHS[props.name]} />
    </svg>
  );
}
