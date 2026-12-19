import { render } from "@testing-library/react";
import { useState } from "react";
import { expect, test } from "vitest";
import { TitleProvider, useDocumentTitle } from "./title.tsx";

function Titled(props: { readonly title: string | null }) {
  useDocumentTitle(props.title);
  return null;
}

function Page(props: {
  readonly title: string | null;
  readonly shown: boolean;
}) {
  const [own, setOwn] = useState<string | null>(null);
  return (
    <TitleProvider onTitle={setOwn}>
      <output>{own ?? "default"}</output>
      {props.shown ? <Titled title={props.title} /> : null}
    </TitleProvider>
  );
}

test("a view's title replaces the default while it is shown", () => {
  const view = render(<Page title="t-1" shown />);
  const output = () => view.container.querySelector("output")?.textContent;
  expect(output()).toBe("t-1");
  view.rerender(<Page title="storefront · map" shown />);
  expect(output()).toBe("storefront · map");
  view.rerender(<Page title={null} shown />);
  expect(output()).toBe("default");
  view.rerender(<Page title="t-2" shown />);
  expect(output()).toBe("t-2");
  view.rerender(<Page title="t-2" shown={false} />);
  expect(output()).toBe("default");
});

test("a view shown with no page around it sets no title, and does not fail", () => {
  const before = document.title;
  expect(() => render(<Titled title="t-1" />)).not.toThrow();
  expect(document.title).toBe(before);
});
