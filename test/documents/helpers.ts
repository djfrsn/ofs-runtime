/** A throwaway `$OFS_HOME` with one open state store, for the tests of `src/documents`. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { Store } from "../../src/exec/store.js";

export interface DocumentHome {
  /** The store of the running test; it is open from `beforeEach` to `afterEach`. */
  open(): Store;
  /** The home folder of the running test. */
  home(): string;
}

/** Points `OFS_HOME` at a fresh folder for each test, opens one factory's store in it. */
export function useDocumentStore(factory: string): DocumentHome {
  let home = "";
  let store: Store | undefined;
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env["OFS_HOME"];
    home = mkdtempSync(join(tmpdir(), `ofs-${factory}-`));
    process.env["OFS_HOME"] = home;
    store = Store.open({ name: factory, root: home });
  });
  afterEach(() => {
    store?.close();
    store = undefined;
    if (previous === undefined) delete process.env["OFS_HOME"];
    else process.env["OFS_HOME"] = previous;
    rmSync(home, { recursive: true, force: true });
  });
  return {
    home: () => home,
    open: () => {
      if (store === undefined) throw new Error("the test needs a store");
      return store;
    },
  };
}
