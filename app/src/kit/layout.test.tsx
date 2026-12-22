/** What the layout says to its stylesheet; that it stands so is `test/browser/next/`. */
import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { Grid, Item, Row, Split, Stack } from "./layout.tsx";

test("a stack and a row take a step for their gap, medium without one", () => {
  const { container } = render(
    <Stack>
      <Row gap="small">
        <Item size="large">One</Item>
      </Row>
    </Stack>,
  );
  const stack = container.querySelector(".ofs-stack");
  expect(stack?.getAttribute("data-gap")).toBe("medium");
  const row = container.querySelector(".ofs-row");
  expect(row?.getAttribute("data-gap")).toBe("small");
  expect(row?.firstElementChild?.getAttribute("data-size")).toBe("large");
});

test("a grid counts its columns, and an item the columns it spans", () => {
  const { container } = render(
    <Grid columns={3}>
      <Item span={2}>Wide</Item>
      <Item>Narrow</Item>
    </Grid>,
  );
  const styles = [...container.querySelectorAll("div")].map((element) =>
    element.getAttribute("style"),
  );
  expect(styles[0]).toContain("--columns: 3");
  expect(styles[1]).toContain("--span: 2");
  expect(styles[2]).toContain("--span: 1");
});

test("a split has its two panes in order", () => {
  const { container } = render(<Split first="small" panes={["List", "One"]} />);
  const panes = [...container.querySelectorAll(".ofs-pane")];
  expect(panes.map((pane) => pane.textContent)).toEqual(["List", "One"]);
  expect(container.firstElementChild?.getAttribute("data-first")).toBe("small");
});
