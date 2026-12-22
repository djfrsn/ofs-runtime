/** Runs before every test file: each test starts from an empty document. */
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// How long `findBy…` waits: a hang-detector, not a measure of a loaded machine's speed.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
});
