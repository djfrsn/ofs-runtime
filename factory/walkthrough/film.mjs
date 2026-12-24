// Takes a page's pictures one after another, each at its own time of the page's clock: the clock
// stands still while a picture is taken, so none is missed however long that lasts. Playwright's
// clock holds the page's timers, its animation frames and its dates; CSS animations and
// transitions are not in it, so `STEP` stops each and moves it on by hand. What is moved by
// neither, a smooth scroll for one, goes on by the real time.
import { linkSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The size of the page in the recording. */
export const SIZE = { width: 1440, height: 900 };
/** Seconds of the whole recording at most. */
export const LONGEST = 40;
/** How long a picture may take before it counts as dropped, in ms. */
const PATIENCE = 5000;

/** The recording is as long as it may be, or its time is over: no more pictures are taken. */
export class Over extends Error {}

/**
 * Moves every animation of the page on by `ms`, and draws the pointer: what is captured holds no
 * pointer of its own. An animation is held when it is first seen, and ended when its time has
 * come, so that the page hears of its end. One the page itself has paused is left alone.
 */
const STEP = `(({ ms, x, y, pressed }) => {
  const held = (window.__walkthroughHeld ??= new WeakSet());
  for (const a of document.getAnimations()) {
    if (!held.has(a)) {
      if (a.playState === 'paused') continue;
      held.add(a);
      a.pause();
      a.currentTime = 0;
      continue;
    }
    if (a.playState !== 'paused') continue;
    const next = Number(a.currentTime) + ms * Math.abs(a.playbackRate || 1);
    if (next >= Number(a.effect.getComputedTiming().endTime)) a.finish();
    else a.currentTime = next;
  }
  const NS = 'http://www.w3.org/2000/svg';
  let pointer = document.getElementById('walkthrough-pointer');
  if (pointer === null) {
    pointer = document.createElementNS(NS, 'svg');
    pointer.id = 'walkthrough-pointer';
    pointer.setAttribute('viewBox', '-20 -20 60 60');
    pointer.setAttribute('aria-hidden', 'true');
    Object.assign(pointer.style, { position: 'fixed', width: '60px', height: '60px', zIndex: '2147483647', pointerEvents: 'none' });
    const ring = pointer.appendChild(document.createElementNS(NS, 'circle'));
    ring.setAttribute('r', '16');
    ring.setAttribute('fill', 'rgb(28 104 247 / 0.35)');
    const arrow = pointer.appendChild(document.createElementNS(NS, 'path'));
    arrow.setAttribute('d', 'M0 0 L0 20 L5 15.5 L8.5 23 L12 21.5 L8.6 14.2 L15 14 Z');
    arrow.setAttribute('fill', '#000');
    arrow.setAttribute('stroke', '#fff');
    arrow.setAttribute('stroke-width', '1.5');
    document.documentElement.append(pointer);
  }
  pointer.style.left = x - 20 + 'px';
  pointer.style.top = y - 20 + 'px';
  pointer.firstChild.style.display = pressed ? '' : 'none';
})`;

/** The name of picture `index`, as ffmpeg counts them. */
export const pictureName = (index) => `${String(index).padStart(5, "0")}.jpg`;

export class Film {
  #page;
  #session;
  #rate;
  #dir;
  #ends;
  #last;
  pointer = { x: SIZE.width / 2, y: SIZE.height / 2, pressed: false };
  /** How many pictures there are, and how many times the browser gave none. */
  count = 0;
  dropped = 0;

  /** `ends` is when no more pictures are taken, by this machine's clock. */
  constructor(page, { rate, dir, ends }) {
    this.#page = page;
    this.#rate = rate;
    this.#dir = dir;
    this.#ends = ends;
    mkdirSync(dir, { recursive: true });
  }

  /** Before the first address is opened: the page's clock stands from its first script on. */
  async start() {
    await this.#page.clock.install();
    await this.#page.clock.pauseAt(Date.now() + 1000);
    this.#session = await this.#page.context().newCDPSession(this.#page);
  }

  get seconds() {
    return this.count / this.#rate;
  }

  /** The page as it is now, or undefined when the browser does not give it in time. */
  async #picture() {
    let late;
    const patience = new Promise((resolve) => {
      late = setTimeout(resolve, PATIENCE);
    });
    const shot = this.#session
      .send("Page.captureScreenshot", { format: "jpeg", quality: 92, optimizeForSpeed: true })
      .catch(() => undefined);
    const taken = await Promise.race([shot, patience]);
    clearTimeout(late);
    return taken?.data;
  }

  /** Puts a picture at the end. The one before it stands for one the browser did not give. */
  #keep(data) {
    if (data === undefined) this.dropped += 1;
    const file = join(this.#dir, pictureName(this.count));
    if (this.#last !== undefined && (data === undefined || data === this.#last.data))
      linkSync(this.#last.file, file);
    else if (data === undefined) return;
    else {
      writeFileSync(file, Buffer.from(data, "base64"));
      this.#last = { data, file };
    }
    this.count += 1;
  }

  /** Moves the page on by one picture. */
  async #move() {
    if (Date.now() > this.#ends) throw new Over("there was no more time to record");
    // Whole milliseconds that add up to the rate.
    const at = (index) => Math.round((index * 1000) / this.#rate);
    const ms = at(this.count + 1) - at(this.count);
    await this.#page.clock.runFor(ms);
    // A page that is just being left has nothing to move; its picture is taken all the same.
    await this.#page
      .evaluate(`${STEP}(${JSON.stringify({ ms, ...this.pointer })})`)
      .catch(() => undefined);
  }

  /** Moves the page on by one picture and takes it. */
  async tick() {
    if (this.seconds >= LONGEST) throw new Over(`the recording ends after ${LONGEST} seconds`);
    await this.#move();
    this.#keep(await this.#picture());
  }

  /** Moves the page on and takes nothing until `ready` says so, for `seconds` at most. */
  async skip(ready, seconds) {
    for (let left = seconds * this.#rate; left > 0 && !(await ready()); left--) await this.#move();
  }

  /** Pictures for `seconds`. */
  async run(seconds) {
    const until = this.count + Math.round(seconds * this.#rate);
    while (this.count < until) await this.tick();
  }

  /** Moves the pointer to a place in half a second, slower towards both ends. */
  async pointTo(x, y) {
    const from = { ...this.pointer };
    const count = Math.round(this.#rate / 2);
    for (let i = 1; i <= count; i++) {
      const way = (1 - Math.cos((Math.PI * i) / count)) / 2;
      this.pointer.x = from.x + (x - from.x) * way;
      this.pointer.y = from.y + (y - from.y) * way;
      await this.#page.mouse.move(this.pointer.x, this.pointer.y);
      await this.tick();
    }
  }

  async click() {
    this.pointer.pressed = true;
    await this.#page.mouse.down();
    await this.run(0.15);
    await this.#page.mouse.up();
    this.pointer.pressed = false;
    await this.tick();
  }
}
