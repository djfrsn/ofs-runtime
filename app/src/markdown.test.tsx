import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Markdown } from "./markdown.tsx";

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
