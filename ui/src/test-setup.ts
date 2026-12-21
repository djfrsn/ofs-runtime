import { afterEach } from "vitest";

// Pure logic tests opt into Node and need neither React nor a document.
if ("document" in globalThis) {
  const { cleanup, configure } = await import("@testing-library/react");

  /**
   * How long `findBy…` waits for an element. The default is 1 s, which is a measure of the
   * machine's speed and not of the page: a view that loads a page of the log makes two requests and
   * renders twice, and a runner that starts 50 worker processes under load went past 1 s there
   * while the page was right. A test that truly hangs still fails, at the file's `testTimeout`
   * (15 s, `vitest.config.ts`).
   */
  configure({ asyncUtilTimeout: 5000 });

  afterEach(() => {
    cleanup();
    window.location.hash = "";
    document.documentElement.removeAttribute("data-theme");
  });
}
