// Makes the recording of the pictures: each with its caption under it, as H.264 in MP4 when this
// machine has ffmpeg, else as what the browser writes. Nothing is fetched for either.
import { spawn } from "node:child_process";
import { linkSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SIZE } from "./film.mjs";

/** The height of what is under the picture: the caption, and room for the player's own controls,
 *  which would else be drawn over it. */
const CAPTION = 100;
export const BAR = CAPTION + 60;
/** How much slower the second pass of a moving walkthrough is. */
export const SLOWER = 4;
/** What x264 is asked for, the best first; the first that fits is taken. */
const QUALITIES = [20, 24, 28, 32, 36];
/** What the browser is asked to write, the first it can. */
const KINDS = ["video/webm;codecs=vp9", "video/mp4;codecs=avc1.640028", "video/webm"];

const escaped = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Draws each step's caption as a picture; gives the files. */
export async function drawCaptions(browser, steps, dir) {
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: SIZE.width, height: BAR } });
  const files = [];
  try {
    for (const [index, { caption, criterion, missing }] of steps.entries()) {
      const words = missing === undefined ? caption : `Not shown: ${caption}`;
      await page.setContent(`<!doctype html><style>
        html { background: #17171a; } body { margin: 0; height: ${CAPTION}px; box-sizing: border-box; padding: 0 32px; display: flex; align-items: center; gap: 20px;
          background: #17171a; border-top: 1px solid #4a4a55; color: #fff; font: 500 25px/32px system-ui, sans-serif; }
        i { font-style: normal; color: #b4b4bd; white-space: nowrap; }
        b { margin-left: auto; font-weight: 600; font-size: 21px; padding: 4px 12px; border-radius: 6px; background: #2f5fd0; white-space: nowrap; }
      </style><i>${index + 1} / ${steps.length}</i><span>${escaped(words)}</span>${criterion === undefined ? "" : `<b>${escaped(criterion)}</b>`}`);
      const file = join(dir, `step-${index}.png`);
      await page.screenshot({ path: file });
      files.push(file);
    }
  } finally {
    await page.close();
  }
  return files;
}

/** One caption for each picture, by the same number as the picture. */
export function captionEach(steps, files, dir) {
  mkdirSync(dir, { recursive: true });
  for (const [index, { first, last }] of steps.entries())
    if (first !== undefined)
      for (let at = first; at <= last; at++)
        linkSync(files[index], join(dir, `${String(at).padStart(5, "0")}.png`));
}

/**
 * The end of what a program said: the whole lines of its last 300 characters, or its last line when
 * that is longer. `record.mjs` takes this machine's folders out of it, which half a path would escape.
 */
export function lastLines(said) {
  const text = said.trim();
  const from = text.length - 300;
  if (from <= 0) return text;
  const cut = text.indexOf("\n", from - 1);
  return text.slice((cut === -1 ? text.lastIndexOf("\n") : cut) + 1);
}

/** Runs ffmpeg; rejects with the end of what it said. */
function ffmpeg(args, ends) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", ["-y", "-nostdin", "-loglevel", "error", ...args], {
      stdio: ["ignore", "ignore", "pipe"],
      timeout: Math.max(1, ends - Date.now()),
      killSignal: "SIGKILL",
    });
    let said = "";
    child.stderr.setEncoding("utf8").on("data", (text) => {
      said += text;
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(lastLines(said) || "it was ended"))));
  });
}

const COLOURS = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p";

/** The recording as H.264 in at most `room` bytes for all of it. */
async function withFfmpeg({ dir, rate, motion, room, ends }) {
  const file = join(dir, "recording.mp4");
  const each = motion ? room / 2 : room;
  for (const quality of QUALITIES) {
    await ffmpeg(
      [
        ...["-framerate", String(rate), "-i", join(dir, "pictures", "%05d.jpg")],
        ...["-framerate", String(rate), "-i", join(dir, "captions", "%05d.png")],
        ...["-filter_complex", `[0:v]${COLOURS}[p];[1:v]${COLOURS}[c];[p][c]vstack`],
        ...["-c:v", "libx264", "-preset", "medium", "-crf", String(quality)],
        ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"],
        ...["-movflags", "+faststart", file],
      ],
      ends,
    );
    if (statSync(file).size > each) continue;
    const videos = [{ file, type: "video/mp4", rate, slower: 1 }];
    if (motion) {
      // The same pictures, each four times as long.
      const slow = join(dir, "recording-slow.mp4");
      await ffmpeg(
        ["-itsscale", String(SLOWER), "-i", file, "-c", "copy", "-movflags", "+faststart", slow],
        ends,
      );
      videos.push({ file: slow, type: "video/mp4", rate, slower: SLOWER });
    }
    return { videos, dropped: 0 };
  }
  throw new Error("the recording is too large at every quality");
}

/**
 * In the page: draws the chosen pictures at `rate` in real time and gives what the browser
 * recorded of it. A picture whose time is over before it can be drawn is left out and counted.
 */
const RECORD = `(async ({ rate, bits, kinds, width, height, bar }) => {
  const type = kinds.find((kind) => MediaRecorder.isTypeSupported(kind));
  if (type === undefined) throw new Error('the browser writes no video');
  const [pictures, captions] = ['pictures', 'captions'].map((id) => [...document.getElementById(id).files]);
  const canvas = Object.assign(document.createElement('canvas'), { width, height: height + bar });
  const pen = canvas.getContext('2d');
  const track = canvas.captureStream(0).getVideoTracks()[0];
  const recorder = new MediaRecorder(new MediaStream([track]), { mimeType: type, videoBitsPerSecond: bits });
  const parts = [];
  recorder.ondataavailable = ({ data }) => parts.push(data);
  const ended = new Promise((resolve) => { recorder.onstop = resolve; });
  const draw = async (index) => {
    const both = await Promise.all([pictures[index], captions[index]].map((file) => createImageBitmap(file)));
    pen.drawImage(both[0], 0, 0);
    pen.drawImage(both[1], 0, height);
    for (const one of both) one.close();
    track.requestFrame();
  };
  recorder.start();
  const start = performance.now();
  let dropped = 0;
  for (let index = 0; index < pictures.length; index++) {
    const wait = start + (index * 1000) / rate - performance.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (-wait > 1000 / rate) dropped += 1;
    else await draw(index);
  }
  await new Promise((resolve) => setTimeout(resolve, 1000 / rate));
  recorder.stop();
  await ended;
  const reader = new FileReader();
  const read = new Promise((resolve) => { reader.onload = resolve; });
  reader.readAsDataURL(new Blob(parts));
  await read;
  return { type: type.split(';')[0], dropped, data: reader.result.split(',')[1] };
})`;

/** The recording as the browser writes it. It takes as long as the recording lasts. */
async function withBrowser({ browser, dir, rate, motion, room, ends }) {
  const listed = (folder) =>
    readdirSync(join(dir, folder))
      .filter((name) => /^\d+\./.test(name))
      .toSorted()
      .map((name) => join(dir, folder, name));
  const pictures = listed("pictures");
  const page = await browser.newPage();
  try {
    await page.setContent('<input id="pictures" type="file" multiple><input id="captions" type="file" multiple>');
    await page.locator("#pictures").setInputFiles(pictures);
    await page.locator("#captions").setInputFiles(listed("captions"));
    const videos = [];
    let dropped = 0;
    let size = 0;
    for (const slower of motion ? [1, SLOWER] : [1]) {
      const seconds = (pictures.length * slower) / rate;
      if (Date.now() + seconds * 1000 > ends) throw new Error("there was no more time to write it");
      // Under the room there is: the browser takes the figure for an aim and not for a limit.
      const bits = Math.floor((room * 8 * 0.7) / (motion ? 2 : 1) / seconds);
      const given = { rate: rate / slower, bits, kinds: KINDS, ...SIZE, bar: BAR };
      const written = await page.evaluate(`${RECORD}(${JSON.stringify(given)})`);
      const file = join(dir, `recording-${slower}.${written.type.split("/")[1]}`);
      writeFileSync(file, Buffer.from(written.data, "base64"));
      size += statSync(file).size;
      dropped += written.dropped;
      videos.push({ file, type: written.type, rate, slower });
    }
    if (size > room) throw new Error("what the browser wrote is too large");
    return { videos, dropped };
  } finally {
    await page.close();
  }
}

/**
 * Makes the recording of `dir/pictures` and `dir/captions`: `{ by, videos, dropped, notes }`. With
 * no videos the document shows a picture of each step.
 */
export async function encode(what) {
  const notes = [];
  for (const [by, make] of [
    ["ffmpeg", withFfmpeg],
    ["the browser", withBrowser],
  ])
    try {
      return { by, ...(await make(what)), notes };
    } catch (error) {
      notes.push(
        error.code === "ENOENT"
          ? `This machine has no ${by}.`
          : `No recording by ${by}: ${error.message.split("\n")[0]}.`,
      );
    }
  return { videos: [], dropped: 0, notes };
}

export const asData = (file, type) => `data:${type};base64,${readFileSync(file, "base64")}`;
