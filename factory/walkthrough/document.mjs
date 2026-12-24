// The one page that is attached to the task: the recording, its captions with the time each begins,
// the stills before and after, the commit, and in words what is missing. It holds everything it
// shows and no script, as the runtime's own pages do (docs/execution.md, "Documents of a task").
import { asData } from "./encode.mjs";
import { partWords } from "./steps.mjs";

/** The largest document that is written; the runtime attaches none over 2 MiB. */
export const LARGEST = 2 * 1024 * 1024 - 1024;

const h = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const STYLE = `:root { color-scheme: light dark; }
body { margin: 0 auto; padding: 24px; max-width: 1440px; font: 16px/1.5 system-ui, sans-serif; }
video, img { display: block; max-width: 100%; height: auto; border: 1px solid #8884; }
h2 { margin: 32px 0 8px; font-size: 20px; }
li { margin: 6px 0; }
time { font-variant-numeric: tabular-nums; font-weight: 600; }
.act, .meta { color: light-dark(#5b5b66, #a9a9b4); font-size: 14px; }
.missing { color: light-dark(#a3280f, #ff9d85); }
figure { margin: 12px 0; } figcaption { margin-bottom: 4px; }`;

const clock = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** What a step does, in words. */
function actWords(step) {
  if (step.act === "open") return `open ${step.address}`;
  if (step.act === "press") return `press ${step.key}`;
  if (step.act === "type") return `type “${step.text}” in ${partWords(step.part)}`;
  if (step.act === undefined) return "";
  return `${step.act === "wait" ? "wait for" : "click"} ${partWords(step.part)}`;
}

function stepHtml(step, picture) {
  const parts = [
    step.at === undefined ? "" : `<time>${clock(step.at)}</time> `,
    h(step.caption),
    step.criterion === undefined ? "" : ` <strong>${h(step.criterion)}</strong>`,
    `<br><span class="act">${h(actWords(step))}</span>`,
    step.missing === undefined
      ? ""
      : `<br><span class="missing">Not shown: ${h(step.missing)}</span>`,
    picture && step.picture !== undefined
      ? `<img alt="The page at the end of this step" src="${asData(step.picture, "image/jpeg")}">`
      : "",
  ];
  return `<li>${parts.join("")}</li>`;
}

const videoHtml = ({ file, type, slower }) =>
  `${slower === 1 ? "" : `<h2>Once more, at 1/${slower} of the speed</h2>`}
<video controls preload="metadata" src="${asData(file, type)}"></video>`;

const stillHtml = ({ address, before, after }) => `<h3><code>${h(address)}</code></h3>
<figure><figcaption>Before the change</figcaption><img alt="Before the change" src="${asData(before, "image/webp")}"></figure>
<figure><figcaption>After the change</figcaption><img alt="After the change" src="${asData(after, "image/webp")}"></figure>`;

/** How the recording was made, in one sentence, or that there is none. */
function madeWords({ videos = [], by, kind, rate, pictures, dropped, seconds }) {
  if (videos.length === 0) return "There is no recording.";
  const drops = `${dropped} of ${pictures} pictures were dropped`;
  return `${kind === "motion" ? "Motion" : "Standard"}: ${Math.round(seconds)} seconds at ${rate} pictures a second, 1440 by 900, written by ${by}; ${drops}.`;
}

function html(told, { stills, pictures }) {
  const { steps, videos = [], commit, base, notes = [] } = told;
  const compared = stills ? (told.stills ?? []) : [];
  const left = [...notes];
  if (!stills && (told.stills ?? []).length > 0)
    left.push("The stills are left out: the document would be too large.");
  if (!pictures && videos.length === 0 && steps.some((step) => step.picture !== undefined))
    left.push("The pictures of the steps are left out: the document would be too large.");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'">
<title>Walkthrough of the changed page</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Walkthrough of the changed page</h1>
<p class="meta">Commit <code>${h(commit)}</code>. ${h(madeWords(told))}</p>
${left.map((note) => `<p class="missing">${h(note)}</p>`).join("\n")}
${videos.map(videoHtml).join("\n")}
<h2>Steps</h2>
<ol>
${steps.map((step) => stepHtml(step, pictures && videos.length === 0)).join("\n")}
</ol>
${compared.length === 0 ? "" : `<h2>Before and after</h2>\n<p class="meta">Before is commit <code>${h(base)}</code>.</p>`}
${compared.map(stillHtml).join("\n")}
</body>
</html>
`;
}

/** The document, with as much of what was made as fits in it. */
export function documentOf(told) {
  for (const holds of [
    { stills: true, pictures: true },
    { stills: false, pictures: true },
  ]) {
    const text = html(told, holds);
    if (Buffer.byteLength(text) <= LARGEST) return text;
  }
  return html({ ...told, videos: [] }, { stills: false, pictures: false });
}
