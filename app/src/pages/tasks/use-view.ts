/** How the page shows its tasks now, and what the reader chooses of it. */
import { useState, useSyncExternalStore } from "react";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import {
  rememberedFinished,
  rememberedView,
  rememberFinished,
  rememberView,
  type View,
  viewIn,
  withView,
} from "./view.ts";

export interface Shown {
  readonly view: View;
  /** The switch of the board: whether it has the finished tasks. */
  readonly finished: boolean;
  readonly setView: (view: View) => void;
  readonly setFinished: (finished: boolean) => void;
}

/** The stages of the columns are those of one factory: `every` factory has a list alone. */
export function useView(factory: string, every: boolean): Shown {
  const { addresses, openStorage } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const { search } = new URL(address, "http://control-room.invalid");
  const [chosen, setChosen] = useState(() => rememberedView(openStorage));
  const [finished, setFinished] = useState(() =>
    rememberedFinished(openStorage),
  );
  const asked = viewIn(search);
  return {
    view: every ? "list" : (asked ?? chosen),
    finished,
    setView: (view) => {
      setChosen(view);
      // Where the browser remembers nothing, the address holds the choice through a reload.
      const kept = rememberView(openStorage, view);
      const next = withView(search, kept ? undefined : view);
      if (next !== withView(search, asked))
        addresses.go(pageAddress(factory, "tasks") + next);
    },
    setFinished: (shown) => {
      setFinished(shown);
      rememberFinished(openStorage, shown);
    },
  };
}
