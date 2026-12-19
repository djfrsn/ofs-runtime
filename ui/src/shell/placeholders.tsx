/** What stands where a view is not built yet, and on an address that is no view. */
import { EmptyState } from "../kit/empty-state.tsx";
import { viewTitle, type ViewId } from "./routes.ts";

export function NotBuilt(props: { readonly view: ViewId }) {
  return (
    <EmptyState
      level={1}
      title={`${viewTitle(props.view)}: not built yet`}
      text="This view is not built in the new page yet. The page that ofs ui serves today has it."
    />
  );
}

export function NotFound(props: { readonly path: string }) {
  return (
    <div>
      <EmptyState
        level={1}
        title="No such page"
        text={`This address is not a view of the control room: #${props.path}`}
      />
      <p className="mt-sm">
        <a href="#/">Go to the overview</a>
      </p>
    </div>
  );
}
