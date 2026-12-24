/**
 * The recording of a walkthrough (`factory/walkthrough/`) in a real browser: once whole, on the
 * pages of this checkout as the stage `walkthrough` records them, and its two halves by
 * themselves, the pictures of a page that moves and the recording made of them. What needs no
 * browser is in `test/factory/walkthrough.test.ts`.
 */
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import {
  BAR,
  captionEach,
  drawCaptions,
  encode,
} from "../../../factory/walkthrough/encode.mjs";
import { Film, SIZE } from "../../../factory/walkthrough/film.mjs";
import { git } from "../../helpers/delivery.js";
import { record } from "../../factory/walkthrough-kit.js";

const MIB = 1024 * 1024;
const cwd = process.cwd();

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-walkthrough-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** What the browser reads of a recording: its size, its length, and the colour at two places. */
async function played(type: string, data: string, at: number) {
  const page = await browser.newPage();
  try {
    await page.setContent("<video muted></video>");
    return await page.evaluate<{
      width: number;
      height: number;
      seconds: number;
    }>(`(async () => {
      const video = document.querySelector('video');
      video.src = 'data:${type};base64,${data}';
      await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error('it does not play')); });
      video.currentTime = ${at};
      await new Promise((resolve) => { video.onseeked = resolve; });
      return { width: video.videoWidth, height: video.videoHeight, seconds: video.duration };
    })()`);
  } finally {
    await page.close();
  }
}

/** A walkthrough that lasts as long as one may: a step that finds nothing takes the longest. */
const LONG = [
  {
    open: "/{factory.storefront}/tasks",
    caption: "The tasks of a factory",
    criterion: "AC1",
  },
  {
    type: {
      role: "searchbox",
      name: "Search tasks",
      text: "show the delivery estimate on the cart page, and nothing but that one",
    },
    caption: "Search narrows the list",
    criterion: "AC2",
  },
  {
    click: { role: "button", name: "Fly to the moon" },
    caption: "A part that is not there",
  },
  { open: "/workbench?section=moon", caption: "An address with nothing" },
  { open: "/workbench?section=chart", caption: "The charts" },
  { click: { role: "button", name: "dark" }, caption: "The same in the dark" },
  { wait: { role: "dialog", name: "Moon" }, caption: "Nothing opens" },
  {
    open: "/{factory.storefront}/tasks/{task.kickback}",
    caption: "A task that was sent back",
  },
];

it("records the steps on the real pages, with each caption, before and after, under 2 MiB for 40 seconds", async () => {
  const r = record({
    cwd,
    dir,
    base: git(cwd, "rev-parse", "HEAD"),
    results: [{ summary: "done", walkthrough: { steps: LONG } }],
  });
  expect(r.code, r.said).toBe(0);
  // On a machine without ffmpeg 40 seconds as the browser writes them have no room: the document
  // then holds a picture of each step in place of the recording, and says why.
  const filmed = !r.said.includes("This machine has no ffmpeg.");
  expect(r.outputs, r.said).toMatchObject({ recorded: filmed });
  const whole = r.document ?? "";
  expect(Buffer.byteLength(whole)).toBe(r.outputs.bytes);
  expect(Buffer.byteLength(whole)).toBeLessThan(2 * MIB);
  // Without the files in it, which no failure should print.
  const text = whole.replaceAll(/;base64,[^"]+/g, "");

  for (const { caption } of LONG) expect(text).toContain(caption);
  expect(text.match(/<strong>AC\d<\/strong>/g)).toHaveLength(2);
  expect(text.match(/<time>/g)).toHaveLength(LONG.length);
  // The two steps that found nothing say so, and the others were played.
  expect(text.match(/Not shown: /g)).toHaveLength(2);
  expect(text).toContain("no button “Fly to the moon” was on the page");
  expect(text).toContain(`Commit <code>${git(cwd, "rev-parse", "HEAD")}`);
  if (!filmed) {
    expect(r.said).toContain(
      "No recording by the browser: what the browser wrote is too large.",
    );
    expect(whole).not.toContain("<video");
    // Each step has the page as it was at its end.
    expect(text.match(/alt="The page at the end of this step"/g)).toHaveLength(
      LONG.length,
    );
    return;
  }
  // Three of the four addresses show something before the change.
  expect(text.match(/alt="Before the change"/g)).toHaveLength(3);
  expect(text.match(/alt="After the change"/g)).toHaveLength(3);
  expect(text).toContain(
    "/workbench?section=moon is new: there is nothing at it before the change.",
  );
  expect(text).toContain("40 seconds at 15 pictures a second, 1440 by 900");
  const [, type = "", data = ""] =
    /<video [^>]*src="data:([\w/]+);base64,([^"]+)"/.exec(whole) ?? [];
  expect(await played(type, data, 1)).toMatchObject({
    width: SIZE.width,
    height: SIZE.height + BAR,
  });
}, 600_000);

it("says so in the document when there is no browser, and ends well", () => {
  const r = record({
    cwd,
    dir,
    base: "",
    results: [{ walkthrough: { steps: LONG.slice(0, 2) } }],
    env: { OFS_UI_BROWSER: "no-such-browser" },
  });
  expect(r.code, r.said).toBe(0);
  expect(r.outputs.recorded).toBe(false);
  expect(r.document).toContain("The pages could not be opened in a browser");
  expect(r.document).toContain("The tasks of a factory");
}, 300_000);

/** A box that crosses the page in half a second, and a number that counts the page's frames. */
const MOVING = `<style>@keyframes go { to { transform: translateX(1200px); } }
  div { width: 100px; height: 100px; background: #1c68f7; animation: go 0.5s linear forwards; }</style>
  <div></div><p>0</p><script>
  let frames = 0;
  const count = () => { document.querySelector('p').textContent = ++frames; requestAnimationFrame(count); };
  requestAnimationFrame(count);
  </script>`;

/** Half a second and a bit of the moving page, 60 pictures a second, each with its caption. */
async function moving() {
  const page = await browser.newPage({ viewport: SIZE });
  const film = new Film(page, {
    rate: 60,
    dir: join(dir, "pictures"),
    ends: Date.now() + 60_000,
  });
  await film.start();
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: MOVING }),
  );
  await page.goto("http://walkthrough.invalid/");
  await film.run(0.6);
  const left = await page.evaluate<number>(
    "document.querySelector('div').getBoundingClientRect().left",
  );
  await page.close();
  const steps = [
    { caption: "A box crosses the page", first: 0, last: film.count - 1 },
  ];
  const captions = join(dir, "captions");
  captionEach(steps, await drawCaptions(browser, steps, captions), captions);
  return { film, left };
}

it("takes every picture of a move at 60 a second, however long a picture takes", async () => {
  const { film, left } = await moving();
  expect({ count: film.count, dropped: film.dropped }).toEqual({
    count: 36,
    dropped: 0,
  });
  // The box ended where it should, and no two pictures of its way are the same.
  expect(left).toBeGreaterThan(1200);
  const pictures = readdirSync(join(dir, "pictures"))
    .toSorted()
    .map((name) => readFileSync(join(dir, "pictures", name), "base64"));
  expect(new Set(pictures.slice(1, 31)).size).toBe(30);
}, 60_000);

/** The recording of the moving page, by whatever `PATH` holds. */
async function movingRecording(path: string | undefined) {
  const { film } = await moving();
  const was = process.env["PATH"];
  process.env["PATH"] = path;
  try {
    const made = await encode({
      browser,
      dir,
      rate: 60,
      motion: true,
      room: MIB,
      ends: Date.now() + 60_000,
    });
    return { ...made, pictures: film.count };
  } finally {
    process.env["PATH"] = was;
  }
}

/** The pictures of an MP4 file and the seconds each is shown, from the tables in it. */
function timesOf(file: string) {
  const bytes = readFileSync(file);
  // After the name of a box: its version and flags, then what it holds.
  const times = bytes.indexOf("stts") + 8;
  const scale = bytes.readUInt32BE(bytes.indexOf("mdhd") + 16);
  let pictures = 0;
  for (let i = 0; i < bytes.readUInt32BE(times); i++)
    pictures += bytes.readUInt32BE(times + 4 + i * 8);
  return {
    pictures,
    rate: Math.round(scale / bytes.readUInt32BE(times + 8)),
    h264: bytes.includes("avc1"),
  };
}

it("makes H.264 at 60 pictures a second with ffmpeg, and once more at a quarter of the speed", async (context) => {
  const made = await movingRecording(process.env["PATH"]);
  context.skip(
    made.notes.includes("This machine has no ffmpeg."),
    "this machine has no ffmpeg",
  );
  expect(made).toMatchObject({ by: "ffmpeg", dropped: 0, notes: [] });
  expect(made.videos.map(({ file }) => timesOf(file))).toEqual([
    { pictures: made.pictures, rate: 60, h264: true },
    { pictures: made.pictures, rate: 15, h264: true },
  ]);
}, 60_000);

it("takes what the browser writes without ffmpeg, and says so", async () => {
  // An `ffmpeg` that fails, and names a file so far from the end that a cut falls in its path.
  const last = `no codec${".".repeat(270)}`;
  const broken = join(dir, "bin");
  mkdirSync(broken);
  writeFileSync(
    join(broken, "ffmpeg"),
    `#!/bin/sh\necho '${join(dir, "pictures")}' >&2\necho '${last}' >&2\nexit 1\n`,
  );
  chmodSync(join(broken, "ffmpeg"), 0o755);
  const made = await movingRecording(
    `${broken}${delimiter}${process.env["PATH"] ?? ""}`,
  );
  expect(made.by).toBe("the browser");
  expect(made.notes).toEqual([`No recording by ffmpeg: ${last}.`]);
  expect(made.videos.map(({ slower }) => slower)).toEqual([1, 4]);
  for (const { file, type } of made.videos)
    expect(await played(type, readFileSync(file, "base64"), 0.1)).toMatchObject(
      { width: SIZE.width, height: SIZE.height + BAR },
    );

  // No `ffmpeg` at all, and no room for what the browser writes: the document then shows a
  // picture of each step.
  const was = process.env["PATH"];
  process.env["PATH"] = join(dir, "captions");
  const none = await encode({
    browser,
    dir,
    rate: 60,
    motion: false,
    room: 1,
    ends: Date.now() + 60_000,
  }).finally(() => {
    process.env["PATH"] = was;
  });
  expect(none).toEqual({
    videos: [],
    dropped: 0,
    notes: [
      "This machine has no ffmpeg.",
      "No recording by the browser: what the browser wrote is too large.",
    ],
  });
}, 120_000);
