import "./icon.css";

/** The icons of a record's page, each drawn on a grid of 24, as the design draws its own. */
const DRAWN = {
  back: "M19 12H5M11 6l-6 6 6 6",
  edit: "M4 20h4L20 8l-4-4L4 16zM14.5 5.5l4 4",
  more: "M9.5 6l6 6-6 6",
  unfold: "M6 9.5l6 6 6-6",
  fold: "M6 14.5l6-6 6 6",
  stage: "M12 3.5L20 8v8l-8 4.5L4 16V8zM4 8l8 4.5L20 8M12 12.5v8",
  worker:
    "M7.5 7.5h9a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM12 4v3.5M8 18.5v2M16 18.5v2M9.5 12.5h.01M14.5 12.5h.01",
  done: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M8.5 12l2.5 2.5 4.5-5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  cross: "M6 6l12 12M18 6L6 18",
  person:
    "M8.5 8a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M5 20c.4-3.6 3.2-6 7-6s6.6 2.4 7 6",
  clock: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M12 7v5l3.5 2",
  warning: "M12 3.5L22 20H2zM12 10v4M12 17h.01",
  info: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M12 11v5M12 8h.01",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  play: "M7 5.5L18.5 12 7 18.5z",
  lock: "M7.5 10.5h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM9.2 12a2.8 2.8 0 1 0 5.6 0 2.8 2.8 0 1 0-5.6 0",
  outside: "M7 17L17 7M9 7h8v8",
  send: "M12 19V5M6 11l6-6 6 6",
  add: "M12 5v14M5 12h14",
};

export type RecordIconName = keyof typeof DRAWN;

/** Beside words, or in a control that has a name, so it is hidden from a screen reader. */
export const RecordIcon = (props: { readonly name: RecordIconName }) => (
  <svg
    className="kit-icon ofs-record-icon"
    data-icon={props.name}
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path d={DRAWN[props.name]} />
  </svg>
);
