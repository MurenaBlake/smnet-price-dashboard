// Answers kept in the page between screens (0.18; 0.19: an action forgets only what it changes,
// and background loading waits for your clicks).
//
// On the shop's hosting every answer costs ~0.6 s before the plugin's own code even starts (WordPress
// loading its ~30 plugins). That part cannot be made faster from inside the plugin, so the page keeps
// what it was told and asks less often:
//   - opened again within 30 s: shown from here, nothing is asked;
//   - kept longer (up to 15 min): shown from here at once AND asked again quietly; the screen updates
//     itself when the new answer arrives (usually nothing visible changes);
//   - older than 15 min, or never loaded: asked, "Loading…" as before.
// An action (every POST) forgets the answers it changes - the switch on Tự động only Tự động, Áp dụng the
// screens with prices, … (api.js says which) - so a screen never shows what was true before your own
// action. The forgotten screens are fetched again in the background a few seconds later (api.js).
// Background work asks at most 2 answers at a time and waits while a screen you opened is loading.
// Kept only while this admin page is open: a reload (or leaving to another WordPress page) starts empty.

// The Overview keeps the comparison it last loaded (per competitor tab) itself (0.17); it is emptied
// with the rest whenever an action forgets "/comparison".
export const overviewCache = new Map();           // site -> { rows, at }

export const FRESH_MS = 30_000;                   // younger: not asked again
export const KEEP_MS = 15 * 60_000;               // older: not shown any more
export const ALL = [""];                          // forget(ALL): every answer (every path starts with "")

const store = new Map();                          // path -> { data, at }
const inFlight = new Map();                       // path -> { g, p }: the request already on its way
let gen = 0;                                      // +1 at every forget()
const forgets = [];                               // [{ gen, prefixes }], the last 100 forgets

export const generation = () => gen;

/** Did an action forget this path after generation g? (then an answer asked for before it is old) */
export function outdated(path, g) {
  return forgets.some((f) => f.gen > g && f.prefixes.some((x) => path.startsWith(x)));
}

/** Forget every kept answer whose path starts with one of prefixes ([""] = all). */
export function forget(prefixes = ALL) {
  gen += 1;
  forgets.push({ gen, prefixes });
  if (forgets.length > 100) forgets.shift();
  const hit = (path) => prefixes.some((x) => path.startsWith(x));
  for (const path of [...store.keys()]) if (hit(path)) store.delete(path);
  for (const path of [...inFlight.keys()]) if (hit(path)) inFlight.delete(path);
  if (hit("/comparison")) overviewCache.clear();
}
export const forgetAll = () => forget(ALL);

/** Keep data as the answer for path (an action's own answer that is the new state, e.g. the switch). */
export function keep(path, data) {
  store.set(path, { data, at: Date.now() });
}

/** The kept answer for path, if it is younger than 15 min: { data, at }. */
export function kept(path) {
  const hit = store.get(path);
  return hit && Date.now() - hit.at < KEEP_MS ? hit : null;
}

/** Ask (once, even if several screens want the same answer at the same time) and keep the answer. */
export function ask(path, fetchAnswer) {
  if (!inFlight.has(path)) {
    const g = gen;
    const p = fetchAnswer(path).then((data) => {
      if (!outdated(path, g)) store.set(path, { data, at: Date.now() });
      return data;
    });
    inFlight.set(path, { g, p });
    p.finally(() => { if (inFlight.get(path)?.p === p) inFlight.delete(path); }).catch(() => {});
  }
  return inFlight.get(path).p;
}

/**
 * Ask for several answers with ONE request (0.25.14): on the hosting every request costs ~0.6 s of WordPress
 * starting up, whatever it asks. fetchMany(paths) resolves to { path: data | Error }; a path missing from it,
 * or a failed fetchMany, is asked on its own with fetchAnswer (so an older plugin without /batch still works).
 * Paths already on their way are left out. Every path gets its own entry in inFlight, so a screen's ask() /
 * show() for it waits for this request instead of sending its own. Resolves when all are answered (never
 * rejects): [{ status: "fulfilled" | "rejected", ... }] per path asked here.
 */
export function askMany(paths, fetchMany, fetchAnswer) {
  const todo = [...new Set(paths)].filter((p) => !inFlight.has(p));
  if (!todo.length) return Promise.resolve([]);
  const g = gen;
  const all = todo.length > 1 ? fetchMany(todo).catch(() => null) : Promise.resolve(null);
  for (const path of todo) {
    const p = all.then(async (answers) => {
      const hit = answers ? answers[path] : undefined;
      if (hit instanceof Error) throw hit;
      const data = hit === undefined ? await fetchAnswer(path) : hit;
      if (!outdated(path, g)) store.set(path, { data, at: Date.now() });
      return data;
    });
    inFlight.set(path, { g, p });
    p.finally(() => { if (inFlight.get(path)?.p === p) inFlight.delete(path); }).catch(() => {});
  }
  return Promise.allSettled(todo.map((path) => inFlight.get(path).p));
}

/** A kept answer younger than 30 s, or a new one. */
export function remember(path, fetchAnswer) {
  const hit = kept(path);
  if (hit && Date.now() - hit.at < FRESH_MS) return Promise.resolve(hit.data);
  return ask(path, fetchAnswer);
}

// ---- you first: background work waits while a screen you opened is loading ----

let waiting = 0;                                  // requests a person is waiting for right now
const SLOTS = 2;                                  // background requests at the same time (at most)
let busy = 0;
const queue = [];                                 // background tasks waiting for a slot, in order
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Count a request a person waits for (a screen, a button) while it runs. */
export async function foreground(promise) {
  waiting += 1;
  try { return await promise; } finally { waiting -= 1; }
}

/** Resolves when nobody waits for a request and the browser tab is visible. */
export async function idle() {
  while (waiting > 0 || (typeof document !== "undefined" && document.hidden)) await sleep(150);
}

async function next() {
  if (busy >= SLOTS || !queue.length) return;
  busy += 1;
  await idle();                                           // choose only when it can start: the front may change
  const item = queue.shift();                             // the queue is in order: first ones in front
  if (!item) { busy -= 1; return; }
  try { item.resolve(await item.task()); } catch (e) { item.reject(e); } finally { busy -= 1; next(); }
}

/**
 * Run task in the background: in order, at most 2 at a time, and only when idle().
 * first: ahead of the ordinary ones (the Tổng quan tabs while you are on Tổng quan, 0.19.1), still in order
 * among themselves.
 */
export function background(task, { first = false } = {}) {
  return new Promise((resolve, reject) => {
    const item = { task, resolve, reject, first };
    const at = first ? queue.findIndex((x) => !x.first) : -1;
    if (at === -1) queue.push(item); else queue.splice(at, 0, item);
    next();
  });
}
