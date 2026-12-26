/** What New task says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { madeUpCard, madeUpOverview } from "../../data/made-up.ts";
import { pageAddress, readAddress } from "../../shell/address.ts";
import { BUILT_PAGES } from "../registry.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { repositoryWords } from "./new-task.tsx";
import { repositoriesQuery, requiresCriteria } from "./reads.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string, server = seededServer(`new-task/${state}`)) {
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./new-task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const field = (name: string) => within(main()).getByLabelText(name);
const type = (name: string, text: string) =>
  fireEvent.change(field(name), { target: { value: text } });
/** The field takes no terminal's words: the page starts the task itself. */
const command = () =>
  main().querySelector(".kit-command") ?? /\bofs \w/.exec(said())?.[0] ?? null;
const said = () => main().textContent ?? "";
/** What a field says of itself beside its label. */
const beside = (name: string) => {
  const ids = field(name).getAttribute("aria-describedby")?.split(" ") ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent);
};
const button = (name: string) => within(main()).getByRole("button", { name });

test("the page has one title, its own, and the frame draws none over it", async () => {
  await open("empty");
  const titles = screen.getAllByRole("heading", { level: 1 });
  expect(titles.map((title) => title.textContent)).toEqual([
    "Start a new factory task",
  ]);
  expect(document.title).toContain("New task");
});

const FIELDS = ["Ticket", "Name", "Criteria"];
const shown = () =>
  FIELDS.filter((name) => within(main()).queryByLabelText(name) !== null);

test("at rest the page has what the design has, and no more", async () => {
  await open("empty");
  expect(shown()).toEqual([]);
  expect(main().textContent).toBe(
    "Start a new factory taskRequestTRepository: storefrontBranch: mainFix a bugAdd a settingWrite docs",
  );
});

test("the fields come with the request, and go with it when they are empty", async () => {
  await open("empty");
  type("Request", "  ");
  expect(shown()).toEqual([]);
  type("Request", "Fix the login");
  expect(shown()).toEqual(FIELDS);
  type("Request", "");
  expect(shown()).toEqual([]);
  // One that holds a value keeps them.
  type("Request", "Fix the login");
  type("Name", "Login");
  type("Request", "");
  expect(shown()).toEqual(FIELDS);
  type("Name", "");
  expect(shown()).toEqual([]);
});

test("each field that may stay empty says so beside its label, and no note does", async () => {
  await open("starts");
  type("Request", "Add a gift message");
  await pass();
  expect(beside("Ticket")).toContain("Optional");
  expect(beside("Name")).toContain("Optional");
  expect(beside("Criteria")).toEqual(["Optional"]);
  expect(beside("Request")).not.toContain("Optional");
  cleanup();
  // A factory that takes no request without criteria: they are not optional there.
  await open("start-refused");
  type("Request", "Add a gift message");
  await pass();
  expect(beside("Ticket")).toContain("Optional");
  expect(beside("Criteria")).toEqual([]);
});

test.each([
  ["x-ofs:\n  request:\n    criteria: required\n", true],
  ["x-ofs:\n  request: { criteria: required } # each one\n", true],
  ["x-ofs: { request: { criteria: 'required' } }\n", true],
  ['name: a\r\nx-ofs:\r\n  request:\r\n    criteria: "required"\r\n', true],
  ["x-ofs:\n  request:\n    # criteria: required\n    other: 1\n", false],
  ["x-ofs:\n  request:\n    criteria: proposed\n", false],
  ["x-ofs:\n  other:\n    criteria: required\n", false],
  ["request:\n  criteria: required\n", false],
  ["", false],
])("whether the file %j requires criteria: %s", (yaml, required) => {
  expect(requiresCriteria(yaml)).toBe(required);
});

test("a key that would be refused is marked until it is put right", async () => {
  await open("empty");
  type("Request", "Fix the login");
  type("Ticket", "t-k3m9qa");
  expect(field("Ticket").getAttribute("aria-invalid")).toBe("true");
  expect(main().textContent).toContain("shaped like a task id");
  type("Ticket", "OFS-13");
  expect(field("Ticket").getAttribute("aria-invalid")).toBe("false");
});

/** Chooses files in the system's chooser, which the button opens. */
async function choose(...files: File[]) {
  const input = main().querySelector<HTMLInputElement>("input[type=file]");
  if (input === null) throw new Error("no field for files");
  const opened = vi.spyOn(input, "click").mockImplementation(() => undefined);
  fireEvent.click(button("Attach files"));
  expect(opened).toHaveBeenCalledOnce();
  opened.mockRestore();
  fireEvent.change(input, { target: { files } });
  await pass();
}

test("+ opens the system's chooser: what is chosen is shown in the box, taken away again, and sent with the task", async () => {
  const server = await open("starts");
  type("Request", "Build the field");
  await choose(
    new File(["<h1>Field</h1>"], "design.html"),
    new File(["png"], "picture.png"),
    new File(["Say thanks"], "My notes.md"),
  );
  expect(screen.queryByLabelText("Path of the file")).toBeNull();
  expect(document.body.textContent).toContain("picture.png");
  expect(document.body.textContent).toContain(
    "A document is an .html, .htm, .md or .txt file.",
  );
  expect(said()).toContain("My-notes.md");
  fireEvent.click(button("Remove design.html"));
  await pass();
  expect(said()).not.toContain("design.html");
  fireEvent.click(button("Start task"));
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/start",
      {
        factory: "storefront-00000001",
        request: "Build the field",
        documents: [{ name: "My-notes.md", content: "Say thanks" }],
      },
    ],
  ]);
});

test("what the control room cannot do is drawn off, and does nothing; a server without acting routes starts no task", async () => {
  await open("empty");
  type("Request", "Fix the login");
  const off = [
    "Start task",
    "Templates",
    "Repository: storefront",
    "Fix a bug",
    "Add a setting",
    "Write docs",
  ];
  for (const name of off) {
    const control = button(name);
    expect(control.getAttribute("aria-disabled"), name).toBe("true");
    expect(control.closest("a"), name).toBeNull();
  }
  const before = main().textContent;
  for (const name of off) fireEvent.click(button(name));
  expect(main().textContent).toBe(before);
  expect(screen.queryByRole("dialog")).toBeNull();
  // On a server that cannot act the button is off however much is written, and nothing is sent.
  expect(button("Start task").getAttribute("aria-disabled")).toBe("true");
  expect(main().textContent).toContain(
    "This control room's server cannot start a task.",
  );
  expect(command()).toBeNull();
});

test("Start task sends what was typed, once, and the page goes to the task", async () => {
  const server = await open("starts");
  expect(button("Start task").getAttribute("aria-disabled")).toBe("true");
  type("Request", "  Add a gift message ");
  expect(button("Start task").getAttribute("aria-disabled")).toBeNull();
  expect(command()).toBeNull();
  type("Ticket", " X-gift ");
  type("Criteria", "1. Printed on the slip\n2. At most 200 characters");
  fireEvent.click(button("Start task"));
  fireEvent.click(button("Start task"));
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/start",
      {
        factory: "storefront-00000001",
        request: "Add a gift message",
        ticket: "X-gift",
        criteria: "1. Printed on the slip\n2. At most 200 characters",
      },
    ],
  ]);
  expect(server.services.addresses.current()).toBe(
    "/storefront-00000001/tasks/t-made01",
  );
});

test("a task that is queued with no runner alive says so as the page goes to it", async () => {
  const server = await open("starts-no-runner");
  type("Request", "Add a gift message");
  fireEvent.click(button("Start task"));
  await pass();
  expect(document.body.textContent).toContain("No runner is alive");
  expect(document.body.textContent).toContain("ofs start");
  expect(server.services.addresses.current()).toContain("/tasks/t-made01");
});

test("while the server has not answered, the button is busy and sends nothing more", async () => {
  const server = await open("starting");
  type("Request", "Add a gift message");
  fireEvent.click(button("Start task"));
  await pass();
  expect(button("Start task").getAttribute("aria-busy")).toBe("true");
  fireEvent.click(button("Start task"));
  await pass();
  expect(server.sent).toHaveLength(1);
  expect(server.services.addresses.current()).toContain("/new-task");
});

test("a start that is under way when the page is left is under way when it is opened again: no second task", async () => {
  const server = await open("starting");
  const { addresses } = server.services;
  type("Request", "Add a gift message");
  fireEvent.click(button("Start task"));
  await pass();
  const here = addresses.current();
  act(() => addresses.go(here.replace("new-task", "tasks")));
  await pass();
  expect(within(main()).queryByLabelText("Request")).toBeNull();
  act(() => addresses.go(here));
  await pass();
  expect(entered()).toMatchObject({ Request: "Add a gift message" });
  expect(button("Start task").getAttribute("aria-busy")).toBe("true");
  fireEvent.click(button("Start task"));
  await pass();
  expect(server.sent).toHaveLength(1);
});

test("a start the server refuses is said under the fields in its words, and can be sent again", async () => {
  const server = await open("start-refused");
  type("Request", "Add a gift message");
  fireEvent.click(button("Start task"));
  await pass();
  const refused = within(main()).getByRole("alert");
  expect(refused.textContent).toContain("The task was not started");
  expect(refused.textContent).toContain(
    "requires acceptance criteria with every request (x-ofs.request.criteria: required in its factory.yaml).",
  );
  expect(refused.textContent).not.toContain("ofs run");
  expect(server.services.addresses.current()).toContain("/new-task");
  expect(button("Start task").getAttribute("aria-busy")).toBeNull();
  fireEvent.click(button("Start task"));
  await pass();
  expect(server.sent).toHaveLength(2);
});

test("a problem in a field and a read-only server each turn the button off and say why", async () => {
  const server = await open("starts");
  type("Request", "Fix the login");
  type("Ticket", "t-k3m9qa");
  expect(button("Start task").getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(button("Start task"));
  await pass();
  expect(server.sent).toEqual([]);
  cleanup();

  await open("read-only");
  type("Request", "Fix the login");
  // The ticket is still there, as it was left.
  type("Ticket", "");
  expect(button("Start task").getAttribute("aria-disabled")).toBe("true");
  expect(main().textContent).toContain("--read-only");
  expect(said()).not.toContain("terminal");
  expect(command()).toBeNull();
});

test.each([
  ["several-repositories", "Repository: storefront +2"],
  ["loading", "Repository: loading"],
])("%s: the chip says %s", async (state, name) => {
  await open(state);
  expect(button(name)).toBeDefined();
});

test("AC6: a factory without a repository has neither the repository nor a branch, and starts without one", async () => {
  await open("no-repository");
  type("Request", "Fix the login");
  await pass();
  expect(said()).not.toMatch(/Repository|Branch/);
  expect(document.querySelectorAll(".kit-request-pick")).toHaveLength(0);
});

test("the chip has the short name, and the pointer is told the whole of each", async () => {
  await open("several-repositories");
  const title = button("Repository: storefront +2").getAttribute("title");
  expect(title).toContain("example-org/storefront, ");
  expect(title?.split(", ")).toHaveLength(3);
});

test("the words of the repository's chip", () => {
  expect(repositoryWords(undefined)).toBe("loading");
  expect(repositoryWords([])).toBeUndefined();
  expect(repositoryWords(["a/b"])).toBe("b");
  expect(repositoryWords(["plain"])).toBe("plain");
  expect(repositoryWords(["a/"])).toBe("a/");
  expect(repositoryWords(["a/b", "c/d", "e/f"])).toBe("b +2");
});

test("a server that names no repositories for the factory, or not the factory, is read as none", () => {
  const { select } = repositoriesQuery(async () => new Response(), "shop-1");
  const answer = (factories: object[]) => select?.({ factories });
  expect(answer([{ id: "shop-1" }])).toEqual([]);
  expect(answer([{ id: "other", repositories: ["a/b"] }])).toEqual([]);
  expect(answer([{ id: "shop-1", repositories: ["a/b"] }])).toEqual(["a/b"]);
});

test("while the server does not answer, the frame says so and the page is not drawn", async () => {
  await open("unavailable");
  await pass(60_000);
  expect(main().textContent).toContain(
    "The control room's server does not answer",
  );
});

test("the page has an address of its own under its factory", () => {
  expect(pageAddress("storefront-00000001", "new-task")).toBe(
    "/storefront-00000001/new-task",
  );
  expect(readAddress("/storefront-00000001/new-task")).toEqual({
    kind: "page",
    factory: "storefront-00000001",
    page: "new-task",
  });
  // Nothing is deeper than it: the frame shows such an address as not found.
  // The page takes no places of its own, which is what the frame goes by.
  expect(readAddress("/storefront-00000001/new-task/t-1")).toMatchObject({
    page: "new-task",
    rest: ["t-1"],
  });
  const entry = BUILT_PAGES.find(({ id }) => id === "new-task");
  expect(entry?.places).toBeUndefined();
});

const ENTERED = {
  Request: "Add a gift message",
  Ticket: "X-gift",
  Name: "Gift message",
  Criteria: "1. Printed on the slip",
};
const enter = () => {
  for (const [name, text] of Object.entries(ENTERED)) type(name, text);
};
const entered = () =>
  Object.fromEntries(
    Object.keys(ENTERED).map((name) => [
      name,
      within(main()).queryByLabelText<HTMLTextAreaElement>(name)?.value,
    ]),
  );
const NOTHING = {
  Request: "",
  Ticket: undefined,
  Name: undefined,
  Criteria: undefined,
};

test("the request has the focus when the page opens", async () => {
  await open("empty");
  expect(document.activeElement).toBe(field("Request"));
});

test("what was typed is there after a reload, and after the page was left and opened again", async () => {
  const { services, sent } = await open("starts");
  enter();
  await pass();
  cleanup();
  await open("starts");
  expect(entered()).toEqual(ENTERED);
  cleanup();

  render(<Shell services={services} />);
  await pass();
  const here = services.addresses.current();
  act(() => services.addresses.go(here.replace("new-task", "tasks")));
  await pass();
  expect(within(main()).queryByLabelText("Request")).toBeNull();
  act(() => services.addresses.go(here));
  await pass();
  expect(entered()).toEqual(ENTERED);
  // Keeping it is the browser's alone.
  expect(sent).toEqual([]);
});

test("another factory's form is empty, and each keeps its own", async () => {
  const overview = madeUpOverview({
    factories: [madeUpCard("storefront", 0), madeUpCard("docs-site", 1)],
    registered: 2,
  });
  const two = new Map([["two", { name: "Two factories", overview }]]);
  const { services } = await open(
    "two",
    seededServer("new-task/two", { "new-task": two }),
  );
  const { addresses } = services;
  enter();
  const here = addresses.current();
  const other = here.replace("storefront-00000001", "docs-site-00000002");
  expect(other).not.toBe(here);
  act(() => addresses.go(other));
  await pass();
  expect(entered()).toEqual(NOTHING);
  type("Request", "Of the other");
  act(() => addresses.go(here));
  await pass();
  expect(entered()).toEqual(ENTERED);
});

test("a task that was started leaves nothing in the form; one that was refused leaves all of it", async () => {
  for (const [state, left] of [
    ["starts", NOTHING],
    ["start-refused", ENTERED],
  ] as const) {
    const server = await open(state);
    enter();
    fireEvent.click(button("Start task"));
    await pass();
    expect(server.sent, state).toHaveLength(1);
    cleanup();
    await open(state);
    expect(entered(), state).toEqual(left);
    cleanup();
  }
});

test("with a storage that throws, the form is typed in, sent and opened again as before", async () => {
  const storage = vi
    .spyOn(window, "localStorage", "get")
    .mockImplementation(() => {
      throw new Error("the storage is blocked");
    });
  const server = await open("starts");
  enter();
  await pass();
  expect(entered()).toEqual(ENTERED);
  fireEvent.click(button("Start task"));
  await pass();
  expect(server.sent).toHaveLength(1);
  expect(server.services.addresses.current()).toContain("/tasks/t-made01");
  cleanup();
  await open("starts");
  expect(entered()).toEqual(NOTHING);
  expect(storage).toHaveBeenCalled();
  storage.mockRestore();
});
