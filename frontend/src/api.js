import { WP } from "./host.js";
import { ALL, ask, askMany, background, foreground, forget, FRESH_MS, generation, keep, kept, outdated, remember } from "./cache.js";

// Small wrapper around fetch for the Spring Boot API (/api/...), or - inside WordPress -
// the plugin's REST API (/wp-json/smnet-pm/v1/...), which gives the same answers.
function url(path) {
  if (!WP) return `/api${path}`;
  // rest_url may already contain "?rest_route=..." when WordPress has no pretty links
  const [p, q] = path.split("?");
  const base = WP.restUrl.replace(/\/$/, "") + p;
  return q ? base + (base.includes("?") ? "&" : "?") + q : base;
}

// What each action changes (0.19): the paths of the answers it makes old. Everything else stays kept.
const PRICES = ["/comparison", "/suggestions", "/price-changes", "/products/", "/auto", "/cleanup"];
const PAIRS = ["/review", "/summary", "/comparison", "/changes", "/products/", "/auto", "/suggestions", "/cleanup"];

// forgets: the answers this action changes (ALL when it is not said). Asked for in the background again
// a few seconds after the last action (refill, below). keepAs: the action's answer IS the new state of
// that screen (the switch answers with the whole Tự động state): kept, so going back is instant.
// quiet: a background request (not counted as waiting).
async function request(path, options = {}, { forgets = ALL, keepAs = null, quiet = false } = {}) {
  if (options.method && options.method !== "GET") {
    let answer;
    try { answer = await foreground(send(path, options)); return answer; } finally {
      forget(forgets);
      if (keepAs && answer !== undefined) keep(keepAs, answer);
      refillSoon();
    }
  }
  return quiet ? send(path, options) : foreground(send(path, options));
}

async function send(path, options) {
  const res = await fetch(url(path), {
    headers: { "Content-Type": "application/json", ...(WP ? { "X-WP-Nonce": WP.nonce } : {}) },
    credentials: "same-origin",
    ...options,
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      message = body.message || body.error || message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  return res.json();
}

const fetchAnswer = (path) => request(path);
const fetchQuietly = (path) => request(path, {}, { quiet: true });

// 0.25.14: the small answers travel together - GET /batch?p[]=/auto&p[]=/mail ... (one WordPress start instead
// of one per answer; class-rest.php SMNET_PM_Batch). The big lists (suggestions, duplicates, cleanup,
// comparison, a product) still come on their own. At most 12 per request (the plugin's limit).
const SMALL = ["/summary", "/changes", "/review", "/catalog", "/shop-changes", "/auto", "/price-changes", "/access", "/mail"];
export const BATCH_MAX = 12;
export const batchable = (path) => SMALL.includes(path.split("?")[0]);

async function fetchMany(list, quiet) {
  const query = list.map((p) => `p[]=${encodeURIComponent(p)}`).join("&");
  const r = await request(`/batch?${query}`, {}, { quiet });
  const out = {};
  for (const p of list) {
    const a = r && r.answers ? r.answers[p] : undefined;
    if (!a) continue;                                          // missing: asked on its own
    out[p] = a.status >= 200 && a.status < 300 ? a.data : new Error((a.data && a.data.message) || `${a.status}`);
  }
  return out;
}
const fetchManyLoud = (list) => fetchMany(list, false);
const fetchManyQuietly = (list) => fetchMany(list, true);

/**
 * A screen's first answers in one request (0.25.14), before its parts ask for them one by one: call it while
 * the screen renders for the first time; each part's show() / get() then shares this request. Answers kept
 * for less than 30 s are not asked again (show() would not ask either).
 */
export function preload(list) {
  if (!WP) return;                                             // the old standalone mode has no /batch
  const todo = list.filter((p) => batchable(p) && !(kept(p) && Date.now() - kept(p).at < FRESH_MS));
  for (let i = 0; i < todo.length; i += BATCH_MAX) askMany(todo.slice(i, i + BATCH_MAX), fetchManyLoud, fetchAnswer);
}
const get = (path) => remember(path, fetchAnswer);

// Where each answer is asked for (the same text is the key under which the page keeps it, cache.js).
export const paths = {
  summary: () => "/summary",
  changes: (days = 8) => `/changes?days=${days}`,
  comparison: (site = "") => `/comparison?site=${site}&fields=ui`,
  product: (id) => `/products/${id}`,
  review: (status, limit = 50, offset = 0, by = "") => `/review?status=${status}&by=${by}&limit=${limit}&offset=${offset}`,
  catalog: () => "/catalog",
  duplicates: () => "/catalog/duplicates",
  cleanup: () => "/cleanup",
  suggestions: () => "/suggestions",
  // 0.25.15: {items, total, matched}; q searches every change, not only the newest 500
  priceChanges: (q = "") => `/price-changes?full=1${q ? `&q=${encodeURIComponent(q)}` : ""}`,
  auto: () => "/auto",
  access: () => "/access",
  mail: () => "/mail",
  shopChanges: () => "/shop-changes",
};

/**
 * For a screen's useEffect: shows the kept answer at once (if any) and, when it is older than 30 s or
 * missing, asks again and shows the new one. set(data) is called once or twice; fail(message) only
 * when there is nothing to show. Returns the clean-up function for useEffect.
 * fresh: never use a kept answer (the review sample asks for the next pairs).
 */
export function show(path, set, fail = () => {}, { fresh = false } = {}) {
  let alive = true;
  const hit = fresh ? null : kept(path);
  if (hit) set(hit.data);
  const go = () => {
    const g = generation();
    ask(path, fetchAnswer).then(
      (data) => {
        if (!alive) return;
        if (!outdated(path, g)) set(data);
        else if (!hit) go();             // your own action changed it while asking: ask again
      },
      (e) => { if (alive && !hit) fail(e.message); });
  };
  if (!hit || Date.now() - hit.at >= FRESH_MS) go();
  return () => { alive = false; };
}

/**
 * After the first screen: the first answer of every other screen, in the background queue (at most 2
 * at a time, waiting while you wait for a screen), so opening those screens the first time is instant too.
 * Stops at the first error. The list is kept for refills after actions.
 */
let screens = [];
export async function prefetch(list = screens) {
  screens = list;
  // 0.25.14: the small ones first, together (one request), then the big ones one by one as before
  const small = WP ? list.filter((p) => batchable(p) && !kept(p)) : [];
  for (let i = 0; i < small.length; i += BATCH_MAX) {
    const part = small.slice(i, i + BATCH_MAX);
    const results = await background(() => askMany(part, fetchManyQuietly, fetchQuietly));
    if (results.some((r) => r.status === "rejected")) return;                  // stops at the first error
  }
  for (const path of list.filter((p) => !small.includes(p))) {
    try { await background(() => (kept(path) ? null : ask(path, fetchQuietly))); } catch { return; }
  }
}

// After an action: the screens it made old are fetched again in the background, 4 s after the LAST
// action (reviewing many pairs in a row asks once at the end, not after every click).
let refillTimer = null;
function refillSoon() {
  clearTimeout(refillTimer);
  refillTimer = setTimeout(() => { if (screens.length) prefetch(); }, 4000);
}

/** One Tổng quan tab in the background queue (Dashboard's tab prefetch, 0.19). */
export const comparisonQuietly = (site) => request(paths.comparison(site), {}, { quiet: true });

/**
 * The mouse rests on a product row for 0.12 s: start asking for that product's page, so it is (almost)
 * ready when clicked. Moving across many rows asks for nothing.
 */
let hoverTimer = null;
export function warmOnHover(path) {
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => { if (!kept(path)) ask(path, fetchAnswer).catch(() => {}); }, 120);
}
export const hoverEnd = () => clearTimeout(hoverTimer);

export const api = {
  // small: last check per site, review counts, last run, number of recent changes
  summary: () => get(paths.summary()),
  // what changed between each product's last two checks; days = how far back
  changes: (days = 8) => get(paths.changes(days)),
  // site: "" = all competitors together, or one competitor (e.g. "phongvu")
  // fields=ui: only the fields the screens use (0.17; the Spring Boot backend ignored unknown parameters)
  comparison: (site = "") => request(paths.comparison(site)),
  product: (id) => get(paths.product(id)),
  // by: "" = everything, "auto" = only pairs the nightly job approved,
  // "sent_back" = only pairs the safety net sent back (the ones that need a person)
  review: (status, limit = 50, offset = 0, by = "") => get(paths.review(status, limit, offset, by)),
  // WordPress only: SMNET's catalog report (duplicates, odd categories, per-category numbers)
  catalog: () => get(paths.catalog()),
  // WordPress only: duplicate cleanup plan (stage 4) - carry out one set / undo it
  cleanup: () => get(paths.cleanup()),
  // hiding / showing pages changes nearly every screen: forget everything
  applyCleanup: (keep, hide) => request("/cleanup/apply", { method: "POST", body: JSON.stringify({ keep, hide }) }),
  undoCleanup: (logId) => request(`/cleanup-log/${logId}/undo`, { method: "POST" }),
  // WordPress only: price suggestions (stage 3) and the log of price changes
  suggestions: () => get(paths.suggestions()),
  // confirmed: the person said yes to a big change (the plugin refuses more than 50% without it, 0.15)
  applySuggestion: (id, price, confirmed = false) =>
    request(`/suggestions/${id}/apply`, { method: "POST", body: JSON.stringify({ price, confirmed }) }, { forgets: PRICES }),
  skipSuggestion: (id, price) => request(`/suggestions/${id}/skip`, { method: "POST", body: JSON.stringify({ price }) }, { forgets: PRICES }),
  priceChanges: (q = "") => get(paths.priceChanges(q)),
  // WordPress only: automatic runs (state, switch, a run in small portions, undo of a whole run)
  auto: () => get(paths.auto()),
  // the price tool's own access key (0.14): shown once when created, revoke cuts access
  access: () => get(paths.access()),
  // 0.23: weekly e-mail + alerts (a person saves the address; "Gửi thử" sends the weekly summary now)
  mail: () => get(paths.mail()),
  mailSave: (body) => request("/mail", { method: "POST", body: JSON.stringify(body) }, { forgets: ["/mail"], keepAs: "/mail" }),
  mailTest: () => request("/mail/test", { method: "POST", body: "{}" }, { forgets: ["/mail"] }),
  accessNew: () => request("/access/new", { method: "POST", body: "{}" }, { forgets: ["/access"] }),
  accessRevoke: () => request("/access/revoke", { method: "POST", body: "{}" }, { forgets: ["/access"] }),
  autoSwitch: (on) => request("/auto/switch", { method: "POST", body: JSON.stringify({ on }) }, { forgets: ["/auto"], keepAs: "/auto" }),
  // an automatic run / its undo changes prices AND hides pages: forget everything
  autoBegin: () => request("/auto/begin", { method: "POST", body: JSON.stringify({ source: "button" }) }),
  autoStep: (run) => request("/auto/step", { method: "POST", body: JSON.stringify({ run, limit: 25 }) }),
  autoUndo: (run) => request(`/auto/runs/${run}/undo`, { method: "POST", body: JSON.stringify({ limit: 25 }) }),
  undoChange: (id) => request(`/price-changes/${id}/undo`, { method: "POST" }, { forgets: PRICES }),
  // WordPress only: pair a competitor page with an SMNET product by hand
  addPair: (smnetId, url) =>
    request(`/products/${smnetId}/pairs`, { method: "POST", body: JSON.stringify({ url }) }, { forgets: PAIRS }),
  duplicates: () => get(paths.duplicates()),
  // WordPress only: products added / renamed / moved to another category in this shop since the
  // price job last looked (0.13)
  shopChanges: () => get(paths.shopChanges()),
  decide: (id, decision) =>
    request(`/review/${id}/decision`, { method: "POST", body: JSON.stringify({ decision }) }, { forgets: PAIRS }),
};
