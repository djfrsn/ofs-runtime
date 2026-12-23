import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Link } from "./link.tsx";
import { ELSEWHERE, LONG, TASKS, UNBROKEN } from "./samples.ts";

const both = () => (
  <>
    <Link text="Failed tasks" to={TASKS} />{" "}
    <Link text="Pull request 12" to={ELSEWHERE} />
  </>
);

const LINK_STATES: readonly BenchState[] = [
  { name: "Rest", draw: both },
  { name: "Hover", force: "hover", draw: both },
  { name: "Focus", force: "focus", draw: both },
  { name: "Pressed", force: "pressed", draw: both },
  {
    name: "Small",
    draw: () => (
      <>
        <Link small text="Metrics" to={TASKS} />{" "}
        <Link small text="Pull request 12" to={ELSEWHERE} />
      </>
    ),
  },
  {
    name: "Not followed",
    draw: () => (
      <Link
        text="An address that is no web address"
        to={{ kind: "outside", url: "mailto:someone@example.com" }}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => <Link text={`${LONG} ${UNBROKEN}`} to={ELSEWHERE} />,
  },
  { name: "No text", draw: () => <Link text="" to={ELSEWHERE} /> },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "link", title: "Link", order: 250, states: LINK_STATES },
];
