/**
 * The states of New task that `new-task.test.ts` draws: the fullest, the longest, the empty and
 * those drawn in a way of their own, with words that say the state is there. What the page says in
 * every state is `app/src/pages/new-task/new-task.test.tsx`'s.
 */
import type { Page } from "playwright";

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

const HOSTILE = 'Don\'t break "quotes", $HOME or `ticks`\nand a second line';

/** Written out here and not read from the app, so a state that is lost there is missed here. */
export const STATES: [
  name: string,
  state: string,
  typing: Typing,
  words: RegExp,
][] = [
  ["empty", "empty", async () => {}, /./],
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
    /Criteria/,
  ],
  [
    "starts",
    "starts",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
    },
    /Criteria/,
  ],
  [
    "start-refused",
    "start-refused",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
      await page.getByRole("button", { name: "Start task" }).click();
    },
    /The task was not started/,
  ],
  [
    "read-only",
    "read-only",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
    },
    /--read-only/,
  ],
  [
    "files",
    "empty",
    async (page) => {
      await fill(page, "Request", HOSTILE);
      await attach(page, "design.html", "notes.md");
    },
    /design\.html[\s\S]*notes\.md/,
  ],
  [
    "refused",
    "empty",
    async (page) => {
      await fill(page, "Request", "Fix the login");
      await fill(page, "Ticket", "t-abcd12");
      await fill(page, "Name", "x".repeat(101));
    },
    /task id/,
  ],
];
