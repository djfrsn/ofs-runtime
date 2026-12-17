/**
 * The control room's page: the shell (product name, navigation, live indicator), the hash
 * router, and the views of `views/registry.ts`. Routes: `#/`, `#/tasks`, `#/task/<id>`,
 * `#/task/<id>/e-<event-id>`.
 */
import { h, replace } from './dom.js';
import { clock } from './format.js';
import { icon, mark } from './icons.js';
import { live, type LiveState } from './live.js';
import type { View, ViewContext } from './view.js';
import { VIEWS } from './views/registry.js';
import { errorBox } from './widgets.js';

const PRODUCT = 'ofs control room';

let controller: AbortController | undefined;
let shown: View | undefined;
const navLinks = new Map<string, HTMLAnchorElement>();

function currentRoute(): string {
  const hash = window.location.hash.replace(/^#/, '');
  return hash === '' ? '/' : hash;
}

function findView(path: string): { view: View; params: Record<string, string> } | undefined {
  for (const view of VIEWS) {
    const params = view.match(path);
    if (params) return { view, params };
  }
  return undefined;
}

function liveIndicator(): HTMLElement {
  const dot = h('span', { class: 'live-dot', 'aria-hidden': 'true' });
  const text = h('span', { class: 'live-text' });
  const box = h('div', { class: 'live', role: 'status', 'aria-live': 'polite' }, dot, text);
  const show = (state: LiveState) => {
    box.classList.toggle('is-live', state.live);
    box.classList.toggle('not-live', !state.live);
    text.textContent = state.live ? 'live' : `not live since ${clock(state.since.toISOString())} · retrying`;
    box.title = state.live ? 'New events appear as they are written' : 'The page lost its connection to ofs ui and is trying again';
  };
  live.onState(show);
  return box;
}

/** Nav entries with a count, and the element that shows it. */
const navCounts = new Map<HTMLElement, () => Promise<number>>();

/** Asks each nav entry with a count for its number. A count that fails is left as it was. */
function refreshNavCounts(): void {
  for (const [badge, count] of navCounts) {
    void count()
      .then((n) => {
        badge.textContent = n > 0 ? String(n) : '';
        badge.hidden = n === 0;
      })
      .catch(() => undefined);
  }
}

function buildShell(): void {
  const header = document.getElementById('shell-header');
  if (!header) return;
  const nav = h('nav', { class: 'nav', 'aria-label': 'Views' });
  for (const view of VIEWS) {
    if (!view.nav) continue;
    const link = h('a', { href: view.nav.href, class: 'nav-link' }, icon(view.nav.icon), h('span', {}, view.nav.label));
    if (view.nav.count) {
      const badge = h('span', { class: 'nav-count', hidden: true, title: `Open gates in ${view.nav.label}` });
      link.appendChild(badge);
      navCounts.set(badge, view.nav.count);
    }
    navLinks.set(view.id, link);
    nav.appendChild(link);
  }
  replace(
    header,
    h('a', { href: '#/', class: 'brand', 'aria-label': `${PRODUCT}: overview` }, mark(), h('span', { class: 'brand-name' }, 'ofs', h('span', { class: 'brand-sub' }, ' control room'))),
    nav,
    h('div', { class: 'shell-spacer' }),
    h('span', { class: 'readonly-note', title: 'This page cannot change anything: answers, cancels and retries happen in your terminal' }, 'read-only'),
    liveIndicator(),
  );
}

async function render(): Promise<void> {
  const main = document.getElementById('main');
  if (!main) return;
  const next = findView(currentRoute());
  if (next && next.view === shown && next.view.update?.(next.params)) return;
  shown = next?.view;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  const path = currentRoute();
  const found = findView(path);
  const unsubscribers: Array<() => void> = [];
  signal.addEventListener('abort', () => unsubscribers.forEach((u) => u()));
  for (const [id, link] of navLinks) {
    const active = found !== undefined && (found.view.navGroup ?? found.view.id) === id;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (!found) {
    document.title = `Not found · ${PRODUCT}`;
    replace(main, h('section', { class: 'empty' }, h('h1', {}, 'No such page'), h('p', {}, 'This address is not a view of the control room. '), h('a', { href: '#/' }, 'Go to the overview')));
    return;
  }
  const ctx: ViewContext = {
    main,
    live,
    signal,
    setTitle: (title) => {
      document.title = title === '' ? PRODUCT : `${title} · ${PRODUCT}`;
    },
    onAppend: (fn) => unsubscribers.push(live.onAppend(fn)),
  };
  try {
    await found.view.render(ctx, found.params);
  } catch (error) {
    if (signal.aborted) return;
    replace(main, errorBox(error instanceof Error ? error.message : String(error)));
  }
}

function focusMain(): void {
  const main = document.getElementById('main');
  // Move focus to the new view for keyboard and screen-reader users, unless a view focused something itself.
  if (main && (document.activeElement === document.body || document.activeElement === null)) main.focus({ preventScroll: true });
}

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
  const filter = document.querySelector<HTMLInputElement>('[data-filter]');
  if (filter) {
    e.preventDefault();
    filter.focus();
    filter.select();
  }
});

window.addEventListener('hashchange', () => {
  void render().then(() => {
    if (!/\/e-/.test(currentRoute())) window.scrollTo({ top: 0 });
    focusMain();
  });
});

buildShell();
refreshNavCounts();
live.onAppend(() => refreshNavCounts());
live.start();
void render();
