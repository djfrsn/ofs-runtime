/** For the tests of what stands in a stage that is over: presses the row of the stages before. */
import { fireEvent, screen } from "@testing-library/react";

export function openEarlier(): void {
  const row = screen.queryByRole("button", { name: /^\d+ earlier stages?$/ });
  if (row !== null) fireEvent.click(row);
}
