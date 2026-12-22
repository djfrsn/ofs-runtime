/** What `checkView` gives, by name. */
import type { CheckedView } from "../../../src/app/view.ts";

type Accepted = Extract<CheckedView, { ok: true }>;
type Refused = Extract<CheckedView, { ok: false }>;

/** A view that passed the check. */
export type ViewData = Accepted["view"];
export type ViewComponent = ViewData["body"][number];
export type ViewProblem = Refused["problems"][number];

/** The component of a type, or of one of several. */
export type PartOf<Type extends ViewComponent["type"]> = Extract<
  ViewComponent,
  { type: Type }
>;
