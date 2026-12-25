/** For the tests of what stands in a stage that is over: opens the line with the stages before. */
import { fireEvent, screen } from "@testing-library/react";

/** In the width of a test the task's path is out of sight, so the line is there if a stage is. */
export function openEarlier(): void {
  const line = screen.queryByRole("button", { name: /^\d+ steps? completed$/ });
  if (line !== null) fireEvent.click(line);
}
