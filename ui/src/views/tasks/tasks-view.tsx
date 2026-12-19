/** The Tasks view: not built yet. `route` carries the id and the query of the address. */
import { NotBuilt } from "../../shell/placeholders.tsx";
import type { Route } from "../../shell/routes.ts";

export function TasksView(props: { readonly route: Route }) {
  return <NotBuilt view={props.route.view ?? "tasks"} />;
}
