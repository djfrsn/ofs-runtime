import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import type { ReactNode } from "react";
import type { Fetcher } from "../../data/api.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { fakeServices } from "../../testing/fakes.ts";
import { LazyText, textPath } from "./lazy-text.tsx";
import { REPLY_REF, TASK } from "./test-data.ts";

/** The page's services, with the test's own server. */
function withServer(fetcher: Fetcher, children: ReactNode) {
  const services = { ...fakeServices(new Map()).services, fetcher };
  return <ServicesProvider services={services}>{children}</ServicesProvider>;
}

/** The text route answers plain text with its size and the next page's offset in headers. */
function textServer(pages: ReadonlyMap<number, string>, total: number) {
  const asked: string[] = [];
  const fetcher: Fetcher = (path) => {
    asked.push(path);
    const offset = Number(new URL(path, "http://x").searchParams.get("offset"));
    const body = pages.get(offset);
    if (body === undefined) {
      return Promise.resolve(
        new Response("gone", { status: 404, statusText: "Not Found" }),
      );
    }
    const next = offset + body.length;
    const headers = new Headers({ "X-Total-Size": String(total) });
    if (next < total) headers.set("X-Next-Offset", String(next));
    return Promise.resolve(new Response(body, { status: 200, headers }));
  };
  return { fetcher, asked };
}

function renderReply(fetcher: Fetcher) {
  render(
    withServer(
      fetcher,
      <LazyText
        taskId={TASK}
        eventId="e-1"
        at="payload.reply"
        label="reply"
        textRef={REPLY_REF}
      />,
    ),
  );
}

test("a long text loads only when opened, then a page at a time, marked as cut until it is all shown", async () => {
  const first = "a".repeat(1024);
  const second = "<script>alert(1)</script>";
  const server = textServer(
    new Map([
      [0, first],
      [1024, second],
    ]),
    1024 + second.length,
  );
  renderReply(server.fetcher);
  expect(server.asked).toEqual([]);
  const button = screen.getByRole("button", { name: "Show reply (2.0 KB)" });
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(server.asked[0]).toBe(
    `${textPath(TASK, "e-1", "payload.reply")}&offset=0&limit=65536`,
  );
  await screen.findByText(/cut: 1 of 1 KB shown/);
  fireEvent.click(screen.getByRole("button", { name: /Load more/ }));
  await screen.findByText(`${first}${second}`);
  expect(screen.queryByText(/cut:/)).toBeNull();
  expect(document.querySelector("script")).toBeNull();
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(button);
  expect(server.asked).toHaveLength(2);
});

test("a text that cannot be read says why", async () => {
  renderReply(textServer(new Map(), 10).fetcher);
  fireEvent.click(screen.getByRole("button", { name: /Show reply/ }));
  await screen.findByText("Could not load: 404 Not Found");
});

const wholeText: Fetcher = () => Promise.resolve(new Response("whole"));

test("a text with no size header is as long as what came", async () => {
  render(
    withServer(
      wholeText,
      <LazyText
        taskId={TASK}
        eventId="e-2"
        at="payload.prompt"
        label="prompt"
        textRef={undefined}
      />,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Show prompt" }));
  await screen.findByText("whole");
  expect(screen.queryByRole("button", { name: /Load more/ })).toBeNull();
});

test("a cut text whose size the server does not say counts what came as its size", async () => {
  const page = "b".repeat(2048);
  const cutText: Fetcher = () =>
    Promise.resolve(
      new Response(page, { headers: { "X-Next-Offset": String(page.length) } }),
    );
  renderReply(cutText);
  fireEvent.click(screen.getByRole("button", { name: /Show reply/ }));
  await screen.findByText("cut: 2 of 2 KB shown");
  expect(
    screen.getByRole("button", { name: "Load more (2 of 2 KB shown)" }),
  ).toBeTruthy();
});
