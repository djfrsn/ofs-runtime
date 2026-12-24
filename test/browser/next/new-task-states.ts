/**
 * The states of New task that `new-task.test.ts` draws: those the made-up server makes and those a
 * person makes by typing, with what the page says in each.
 */
import type { Page } from "playwright";

/** At rest the page has the design's parts and no more: its last words are the last suggestion's. */
const AT_REST = /Write docs\s*$/;

/** What a person does to make a state, after the page of a seeded state is drawn. */
type Typing = (page: Page) => Promise<void>;

export const fill = (page: Page, label: string, text: string) =>
  page.getByRole("main").getByLabel(label).fill(text);

/** Chooses made-up files of these names in the system's own chooser, which + opens. */
export async function attach(page: Page, ...names: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Attach files" }).click();
  const files = await chooser;
  await files.setFiles(
    names.map((name) => ({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(`The text of ${name}`),
    })),
  );
}

export const HOSTILE =
  'Don\'t break "quotes", $HOME or `ticks`\nand a second line';

/** Written out here and not read from the app, so a state that is lost there is missed here. */
export const STATES: [
  name: string,
  state: string,
  typing: Typing,
  words: RegExp,
][] = [
  ["empty", "empty", async () => {}, AT_REST],
  [
    "several-repositories",
    "several-repositories",
    async () => {},
    /storefront \+2/,
  ],
  ["no-repository", "no-repository", async () => {}, /not known/],
  [
    "long-names",
    "long-names",
    async (page) => {
      await fill(page, "Request", "Check that it still merges. ".repeat(30));
      await fill(page, "Ticket", `X-${"long-key-".repeat(6)}`);
      await fill(page, "Name", "A name as long as a name may be ".repeat(3));
      await fill(
        page,
        "Criteria",
        "It still merges with no conflict. ".repeat(12),
      );
      await attach(page, `${"a-name-with-no-break-".repeat(8)}.md`);
    },
    /ofs run 'Check that it still merges\./,
  ],
  [
    "starts",
    "starts",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
    },
    /Start task queues it for the runner/,
  ],
  [
    "starts-no-runner",
    "starts-no-runner",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
      await page.getByRole("button", { name: "Start task" }).click();
      await page.getByText("No runner is alive").waitFor();
    },
    /./,
  ],
  [
    "starting",
    "starting",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
      await page.getByRole("button", { name: "Start task" }).click();
      await page.locator('.kit-request-send[aria-busy="true"]').waitFor();
    },
    /Start task queues it for the runner/,
  ],
  [
    "start-refused",
    "start-refused",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
      await page.getByRole("button", { name: "Start task" }).click();
    },
    /The task was not started[\s\S]*requires acceptance criteria/,
  ],
  [
    "read-only",
    "read-only",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
    },
    /--read-only[\s\S]*Run this in your terminal/,
  ],
  ["loading", "loading", async () => {}, /loading/],
  [
    "unavailable",
    "unavailable",
    async () => {},
    /The control room's server does not answer/,
  ],
  [
    "typed",
    "empty",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
      await fill(page, "Ticket", "X-gift-message");
      await fill(page, "Name", "Gift message");
      await fill(page, "Criteria", "1. The message is printed on the slip");
    },
    /--ticket X-gift-message --name 'Gift message' --criteria '<a file with the criteria>'/,
  ],
  [
    "files",
    "empty",
    async (page) => {
      await fill(page, "Request", HOSTILE);
      await attach(page, "design.html", "notes.md");
    },
    /--attach design\.html --attach notes\.md/,
  ],
  [
    "not-attached",
    "empty",
    async (page) => {
      await attach(page, "picture.png");
      await page.getByText(/A document is an \.html/).waitFor();
    },
    AT_REST,
  ],
  [
    "refused",
    "empty",
    async (page) => {
      await fill(page, "Request", "Fix the login");
      await fill(page, "Ticket", "t-abcd12");
      await fill(page, "Name", "x".repeat(101));
    },
    /Put right what is marked above/,
  ],
];
