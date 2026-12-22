import "./icon.css";

/** Every icon of the kit, each drawn on a grid of 16. */
const PATHS = {
  up: "M8 13V3M4 7l4-4 4 4",
  down: "M8 3v10M4 9l4 4 4-4",
  level: "M3 8h10",
  outside: "M6 4h6v6M12 4l-8 8",
  previous: "M10 4 6 8l4 4",
  next: "M6 4l4 4-4 4",
  open: "M4 6l4 4 4-4",
  close: "M4 4l8 8M12 4l-8 8",
  check: "M3 8.5l3.5 3.5L13 5",
};

/** Beside words, or in a control that has a name, so it is hidden from a screen reader. */
export function Icon(props: { readonly name: keyof typeof PATHS }) {
  return (
    <svg className="kit-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[props.name]} />
    </svg>
  );
}
