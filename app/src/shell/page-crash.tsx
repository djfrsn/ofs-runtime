/**
 * What stands in the page area when a page throws while it draws. Without it one fault in one page
 * takes the sidebar and the top bar with it and leaves an empty window. The frame stays, the fault
 * is said, and going to another place draws that place: `at` is where the window is, and a change
 * of it forgets the fault.
 */
import { Component, type ReactNode } from "react";
import { Button } from "../kit/button.tsx";
import { ErrorNotice } from "../kit/data-state.tsx";

interface Props {
  readonly at: string;
  readonly children: ReactNode;
}

interface State {
  readonly at: string;
  readonly fault?: string | undefined;
}

export class PageCrash extends Component<Props, State> {
  override state: State = { at: this.props.at };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { fault: error instanceof Error ? error.message : String(error) };
  }

  static getDerivedStateFromProps(props: Props, state: State): State | null {
    return props.at === state.at ? null : { at: props.at, fault: undefined };
  }

  override render() {
    if (this.state.fault === undefined) return this.props.children;
    return (
      <ErrorNotice
        what="This page could not be drawn."
        next={`The page's own code failed: ${this.state.fault}. The rest of the control room works; loading the page again usually draws it.`}
        action={
          <Button onClick={() => window.location.reload()}>
            Load the page again
          </Button>
        }
      />
    );
  }
}
