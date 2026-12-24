/**
 * What each part of the proof page does, without a browser. That the libraries run under the
 * server's policy, and the look of it, is `test/browser/next/`.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";
import { z } from "zod";
import "./no-eval.ts";
import { App } from "./app.tsx";
import { SAMPLES } from "./code.tsx";
import { Markdown } from "./markdown.tsx";

class FakeStream extends EventTarget {
  closed = false;
  close(): void {
    this.closed = true;
  }
  say(type: string, data: string): void {
    act(() => {
      this.dispatchEvent(new MessageEvent(type, { data }));
    });
  }
}

function open() {
  const stream = new FakeStream();
  const openStream = () => stream;
  const page = render(<App openStream={openStream} />);
  return { stream, page };
}

test("zod parses without compiling, so the page never asks for eval", () => {
  expect(z.config().jitless).toBe(true);
});

test("the live value follows the stream, and an unreadable message changes nothing", () => {
  const { stream, page } = open();
  const value = screen.getByRole("status");
  expect(value.textContent).toBe("none since this page was opened");
  stream.say("hello", "{}");
  expect(screen.getByText("live")).toBeTruthy();
  stream.say("append", '{"taskId":"t-1","type":"stage.ended"}');
  expect(value.textContent).toBe("stage.ended in t-1");
  stream.say("append", "not json");
  stream.say("append", '{"taskId":2}');
  act(() => {
    stream.dispatchEvent(new Event("append"));
  });
  expect(value.textContent).toBe("stage.ended in t-1");
  stream.say("error", "");
  expect(screen.getByText("not live, retrying")).toBeTruthy();
  page.unmount();
  expect(stream.closed).toBe(true);
});

test("the dialog, the popover and the toast open", async () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
  const dialog = await screen.findByRole("dialog", { name: "A dialog" });
  fireEvent.click(within(dialog).getByRole("button"));
  fireEvent.click(await screen.findByText("Open popover"));
  expect(await screen.findByText("A popover")).toBeTruthy();
  fireEvent.click(screen.getByText("Show toast"));
  expect(await screen.findByText("A toast")).toBeTruthy();
});

test("the command list opens and says what was chosen", async () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Open commands" }));
  fireEvent.click(await screen.findByText("Go to metrics"));
  expect(await screen.findByText("Chosen: Go to metrics")).toBeTruthy();
});

const code = () => document.querySelector("pre code");

test("the code is highlighted, and every language can be chosen", async () => {
  open();
  expect(code()?.textContent).toBe(SAMPLES[0].code);
  for (const { label, code: text } of SAMPLES.slice(1)) {
    fireEvent.click(screen.getByRole("combobox"));
    const option = await screen.findByRole("option", { name: label });
    fireEvent.pointerDown(option);
    fireEvent.click(option);
    await expect.poll(() => code()?.textContent).toBe(text);
    const colours = [...document.querySelectorAll("pre span")].map((span) =>
      span.getAttribute("data-token"),
    );
    expect(new Set(colours).size, label).toBeGreaterThan(1);
  }
});

test("only the rows in view are in the document", () => {
  // The test DOM lays nothing out: every element is given the height of the list.
  const height = vi
    .spyOn(HTMLElement.prototype, "clientHeight", "get")
    .mockReturnValue(224);
  onTestFinished(() => height.mockRestore());
  open();
  const region = screen.getByRole("region", { name: "5,000 rows" });
  const rows = within(region).getAllByRole("listitem");
  expect(rows[0]?.textContent).toBe("Row 1");
  expect(rows.length).toBeLessThan(30);
});

test("Markdown makes no element of raw HTML or an image, and links only web addresses", () => {
  const { container } = render(
    <Markdown
      text={[
        "**bold** <script>alert(1)</script>",
        "![shot](https://example.com/a.png)",
        "[run](javascript:alert(1)) [mail](mailto:a@example.com)",
        "[web](https://example.com/x)",
      ].join("\n\n")}
    />,
  );
  expect(container.querySelector("strong")?.textContent).toBe("bold");
  expect(container.querySelector("script, img")).toBeNull();
  expect(container.textContent).toContain("<script>alert(1)</script>");
  const links = screen.getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "https://example.com/x",
  ]);
  expect(links[0]?.getAttribute("rel")).toBe("noopener noreferrer");
  expect(links[0]?.getAttribute("title")).toBe("https://example.com/x");
});
