/**
 * A view's own title for the document ("t-1a2b" on a task's page, "storefront · map" on the Map),
 * in place of its name in the navigation. The page keeps composing it: what needs a person first,
 * the product last ("(3) t-1a2b · ofs control room"). A view rendered on its own (in a test)
 * has no page around it, and its title goes nowhere.
 */
import { createContext, type ReactNode, useContext, useEffect } from "react";

type SetTitle = (title: string | null) => void;

const TitleContext = createContext<SetTitle>(() => undefined);

export function TitleProvider(props: {
  readonly onTitle: SetTitle;
  readonly children: ReactNode;
}) {
  return (
    <TitleContext.Provider value={props.onTitle}>
      {props.children}
    </TitleContext.Provider>
  );
}

/**
 * Sets the view's title while the view is shown; `null` keeps the default (the view's name). The
 * default comes back when the view goes.
 */
export function useDocumentTitle(title: string | null): void {
  const setTitle = useContext(TitleContext);
  useEffect(() => {
    setTitle(title);
    return () => setTitle(null);
  }, [setTitle, title]);
}
