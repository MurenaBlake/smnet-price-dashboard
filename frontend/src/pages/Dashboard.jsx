import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, comparisonQuietly, hoverEnd, paths, show, warmOnHover } from "../api.js";
import { background, generation, KEEP_MS, outdated, overviewCache as cache } from "../cache.js";
import StatusBadge from "../StatusBadge.jsx";
import { COMPARABLE, KINDS, STATUSES, kindsOf, pct, siteName, slugTitle, sortSites, vnd } from "../format.js";
import { feature } from "../host.js";
import { statusLabel, useLang } from "../i18n.jsx";
import { useVat } from "../vat.jsx";

const PAGE_SIZE = 50;
const TOLERANCE = 2;               // "about equal" band in %, same default as the backend
const FRESH_MS = 60_000;           // a tab opened in the last minute is shown without asking again
const inFlight = new Map();         // site -> { g, p }: the request already on its way (never ask twice at once)

// One competitor tab: from the request already running, or a new one; the answer goes into the cache.
// A request started before your own action (Apply, undo…) is not reused or kept (0.18).
// quiet: the background prefetch (0.19: waits while you wait for something, at most 2 background requests at a time).
function loadTab(site, quiet = false) {
  const g = generation();
  const running = inFlight.get(site);
  if (!running || outdated("/comparison", running.g)) {
    const p = (quiet ? comparisonQuietly(site) : api.comparison(site))
      .then((c) => { if (!outdated("/comparison", g)) cache.set(site, { rows: c, at: Date.now() }); return c; })
      .finally(() => { if (inFlight.get(site)?.p === p) inFlight.delete(site); });
    inFlight.set(site, { g, p });
  }
  return inFlight.get(site).p;
}
const BIG = 20;                    // % - ask again before applying a bigger price change
const PILES = ["person", "auto", "alone", "applied", "stale"];

// Price suggestions live in this table too (WordPress only): which pile a product's suggestion
// is in - needs a person / goes automatically / left alone (scraper/automation.py) - or "applied".
// "stale" = the shop's price changed after the suggestion was made: it needs a new plan (push_to_wp.py).
const pileOf = (s) => (!s ? null : s.state === "applied" ? "applied" : s.state === "changed" ? "stale"
  : s.state === "open" ? s.pile || "person" : null);
const PILL = { person: "amber", auto: "green", alone: "grey", applied: "green", stale: "grey" };


// 0.25.15 (1 Dec 2026, Khanh): Tổng quan keeps its filters (tab, chips, search, category, brand, page) when you
// open a product and come back, while the browser tab is open (sessionStorage: gone when the tab is closed).
const SAVED = "smnet-pm-overview";
function readSaved() {
  try { return JSON.parse(sessionStorage.getItem(SAVED) || "null"); } catch { return null; }
}
function writeSaved(v) {
  try { v ? sessionStorage.setItem(SAVED, JSON.stringify(v)) : sessionStorage.removeItem(SAVED); } catch { /* private mode: not kept */ }
}
const FILTER_PARAMS = ["category", "brand", "pile", "kind"];
const filterParams = (p) => {
  const n = new URLSearchParams();
  for (const k of FILTER_PARAMS) if (p.get(k)) n.set(k, p.get(k));
  return n.toString();
};

// A row after its SMNET price changed (a suggestion was applied): gap and status worked out again.
// 0.20: against the cheapest price WITHOUT VAT (cheapest_price_ex), like the plugin.
function reprice(r, price) {
  if (r.cheapest_price === null) return { ...r, smnet_price: price };
  const ex = r.cheapest_price_ex ?? r.cheapest_price;
  const gap = price - ex;
  const gap_pct = Math.round((gap * 1000) / ex) / 10;
  const status = Math.abs(gap_pct) <= TOLERANCE ? "about equal" : gap > 0 ? "SMNET more expensive" : "SMNET cheaper";
  return { ...r, smnet_price: price, gap, gap_pct, status };
}

// Comparison rows per competitor tab ("" = all), kept while the app is open, so
// switching back to a tab is instant. A newer copy is fetched quietly after a minute.

// The four groups of the price-position bar
const GROUPS = {
  up: ["SMNET more expensive"],
  eq: ["about equal"],
  down: ["SMNET cheaper"],
  na: STATUSES.filter((s) => !COMPARABLE.includes(s)),
};

function PositionBar({ busy, counts, active, onPick, t, tolerance }) {
  const n = (g) => GROUPS[g].reduce((a, s) => a + (counts[s] || 0), 0);
  const total = Object.keys(GROUPS).reduce((a, g) => a + n(g), 0) || 1;
  const segs = ["up", "eq", "down", "na"].filter((g) => n(g) > 0);
  return (
    <div className={`position ${busy ? "busy" : ""}`} role="group">
      {segs.map((g) => (
        <button key={g} className={`seg-${g}`} aria-pressed={active === g}
                style={{ flexGrow: Math.max(n(g) / total, 0.09), flexBasis: 0 }}
                onClick={() => onPick(active === g ? null : g)}
                title={g === "eq" ? `${t.seg.eq}: ${t.eqNote(tolerance)}` : t.seg[g]}>
          <span className="v num">{n(g)}</span>
          <span className="l">{t.seg[g]}</span>
        </button>
      ))}
    </div>
  );
}

// The competitor price shown in the table: the cheapest one in stock, or - if
// every competitor is out of stock - that price crossed out.
function CompetitorCell({ row, showSite, t }) {
  const { money } = useVat();
  let offer = row.cheapest_price !== null
    ? { price: row.cheapest_price, url: row.cheapest_url, site: row.cheapest_site, in_stock: 1 }
    : row.offers.find((o) => o.price !== null && o.price !== undefined);
  if (!offer) return <span className="sub">–</span>;
  const oos = offer.in_stock === 0;
  return (
    <>
      <a href={offer.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
         className={`comp-price num ${oos ? "oos" : ""}`}>{vnd(money(offer.price, "incl"))}</a>
      {(showSite || oos) && (
        <div className="sub">{[showSite && siteName(offer.site), oos && t.outOfStock].filter(Boolean).join(" · ")}</div>
      )}
    </>
  );
}

// The suggestion of a row, as two table cells that keep the rhythm of the other columns:
//   "Đề xuất"   the suggested price, and under it the change in %
//   last cell   the pile as one pill and, while the suggestion is open, Apply / Skip
// Why (the reasons, the notes of scraper/pricing.py, every competitor's price) is in the hover text.
function SuggestionCells({ r, s, t, writes, busy, error, act }) {
  const { money } = useVat();
  const pile = pileOf(s);
  const stop = (e) => e.stopPropagation();          // the row itself opens the product page
  if (!s || (!pile && s.state !== "skipped")) return <><td className="r sub" onClick={stop}>–</td><td onClick={stop} /></>;
  if (s.state === "skipped") {
    return <><td className="r sub" onClick={stop}>–</td>
      <td className="sug-do" onClick={stop}><span className="pill pill-grey">{t.price3.states.skipped}</span></td></>;
  }
  const open = s.state === "open";
  const step = s.auto && s.auto_price !== s.suggested;
  const why = pile === "stale" ? t.sug.staleHelp : [
    ...(s.hold || []).map((h) => t.auto.priceReasons[h] || h),
    step ? t.price3.stepNow(vnd(money(s.auto_price)), pct(s.auto_pct)) : null, ...s.notes,
    // a suggestion's market prices are without VAT when it says so (vat_rate, price job 0.20)
    ...s.market.map((m) => `${siteName(m.site)}: ${vnd(money(m.price, s.vat_rate ? "ex" : "incl"))}`)].filter(Boolean).join("\n");
  return (
    <>
      <td className="r num" onClick={stop} title={why}>
        {open ? (
          <>
            <div className="sug-price">{vnd(money(s.suggested))}</div>
            <div className={`sub gap ${s.change_pct > 0 ? "up" : "down"}`}>{pct(s.change_pct)}</div>
          </>
        ) : <span className="sub">–</span>}
      </td>
      <td className="sug-do" onClick={stop} title={why}>
        <span className={`pill pill-${PILL[pile]}`}>{t.sug.piles[pile]}</span>
        {open && (
          <div className="sug-actions">
            <button className="btn btn-primary" disabled={!writes || busy} onClick={() => act(r, s, "apply")}>{t.price3.apply}</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => act(r, s, "skip")}>{t.price3.skip}</button>
          </div>
        )}
        {error && <div className="notice sug-error">{error}</div>}
      </td>
    </>
  );
}

// CSV of what is currently on screen (Excel-friendly, keeps Vietnamese text)
function downloadCsv(rows, sites, lang, t, sug) {
  // 0.20: SMNET's prices and the suggestion are without VAT, the competitors' prices as their pages show them
  // (with VAT); cheapest_price_ex = the cheapest without VAT, what gap / gap_pct are measured against
  const head = ["status", "flag", "gap_pct", "gap", "code", "smnet_title", "category", "brand", "smnet_price_excl_vat",
    "cheapest_site", "cheapest_price_incl_vat", "cheapest_price_excl_vat", ...sites.map((s) => `${s}_price_incl_vat`),
    "smnet_url", "suggested_price_excl_vat", "suggestion"];
  const esc = (v) => (v === null || v === undefined ? "" : `"${String(v).replace(/"/g, '""')}"`);
  const lines = rows.map((r) => {
    const by = Object.fromEntries(sites.map((s) => [s, r.offers.find((o) => o.site === s)]));
    const s = sug?.by[r.smnet_id];
    const pile = pileOf(s);
    return [statusLabel(lang, r.status), r.flag ? t.flag[r.flag] : "", r.gap_pct, r.gap, r.code, r.smnet_title,
      r.category_path || r.category, r.brand, r.smnet_price,
      r.cheapest_site, r.cheapest_price, r.cheapest_price_ex, ...sites.map((x) => by[x]?.price), r.smnet_url,
      pile ? s.suggested : "", pile ? t.sug.piles[pile] : ""].map(esc).join(",");
  });
  const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `smnet-so-sanh-gia-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

export default function Dashboard() {
  const { money, mode: vatMode } = useVat();
  const navigate = useNavigate();
  const { t, lang } = useLang();
  const [rows, setRows] = useState(null);
  const [loadingSite, setLoadingSite] = useState(null); // a tab being fetched (old rows stay visible)
  const [competitors, setCompetitors] = useState([]);  // sites with products, best-known first
  const [error, setError] = useState(null);
  // category / brand (WordPress only: the rows carry them there). Kept in the address, so the
  // address can be shared: #/?category=Thiết bị mạng
  const [params, setParams] = useSearchParams();
  // what was on screen last time (0.25.15): used when the address has no filters of its own, or the same ones
  const [saved] = useState(() => {
    const v = readSaved();
    const here = filterParams(params);
    return v && (!here || here === v.params) ? v : null;
  });
  const [site, setSite] = useState(saved?.site || "");        // "" = all competitors together
  const [group, setGroup] = useState(saved?.group || null);   // up / eq / down / na / null
  const [status, setStatus] = useState(saved?.status || "");  // one exact status inside "na"
  const [query, setQuery] = useState(saved?.query || "");
  const [flagged, setFlagged] = useState(!!saved?.flagged);   // only rows the safety net flagged
  const [page, setPage] = useState(saved?.page || 0);
  useEffect(() => {                                  // the address's filters back (they live in the address)
    if (saved?.params && !filterParams(params)) setParams(new URLSearchParams(saved.params), { replace: true });
  }, []);
  const category = params.get("category") || "";
  const brand = params.get("brand") || "";
  const setParam = (k, v) => setParams((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n; });
  // price suggestions (WordPress only), by SMNET id; ?pile=person shows only one pile
  const pile = PILES.includes(params.get("pile")) ? params.get("pile") : "";
  const kind = KINDS.includes(params.get("kind")) ? params.get("kind") : "";   // 0.25.15: ?kind=upBig
  const [sug, setSug] = useState(null);               // { writes, by: {smnet_id: suggestion} }
  const [busy, setBusy] = useState(null);
  const [rowError, setRowError] = useState({});
  useEffect(() => {
    if (!feature("pricing")) return;
    return show(paths.suggestions(),
      (d) => setSug({ writes: d.writes_enabled, by: Object.fromEntries(d.items.map((s) => [s.smnet_id, s])) }),
      () => setSug(null));
  }, []);
  const act = async (r, s, what) => {
    const big = what === "apply" && Math.abs(s.change_pct) >= BIG;
    if (big && !window.confirm(t.price3.confirmBig(s.title, vnd(money(s.price)), vnd(money(s.suggested)), pct(s.change_pct))
      + (vatMode === "incl" ? "\n" + t.vat.written(vnd(s.suggested)) : ""))) return;
    setBusy(r.smnet_id);
    setRowError((e) => ({ ...e, [r.smnet_id]: null }));
    try {
      if (what === "apply") await api.applySuggestion(s.smnet_id, s.suggested, big);
      else await api.skipSuggestion(s.smnet_id, s.suggested);
      setSug((x) => ({ ...x, by: { ...x.by, [s.smnet_id]: { ...s, state: what === "apply" ? "applied" : "skipped" } } }));
      if (what === "apply") {                          // the table shows the new price at once
        cache.clear();
        setRows((all) => all.map((x) => (x.smnet_id === r.smnet_id ? reprice(x, s.suggested) : x)));
      }
    } catch (e) {
      setRowError((x) => ({ ...x, [r.smnet_id]: e.message }));
    } finally {
      setBusy(null);
    }
  };

  // The competitor tabs: once, from the small /summary answer.
  useEffect(() => show(paths.summary(),
    (s) => setCompetitors(sortSites(s.sites.filter((x) => x.site !== "smnet" && x.checks > 0).map((x) => x.site))),
    setError), []);

  // Choosing a competitor compares with that one only. A tab seen before shows at once.
  // 0.19.1: a tab seen in the last 15 min is NOT greyed out while it is refreshed (Khanh: coming back to
  // Tổng quan looked like a 2 s wait); only a tab never seen waits with the grey table.
  useEffect(() => {
    const hit = cache.get(site);
    const usable = hit && Date.now() - hit.at < KEEP_MS;
    if (usable) setRows(hit.rows);
    if (usable && Date.now() - hit.at < FRESH_MS) return;
    let current = true;
    if (!usable) setLoadingSite(site);
    loadTab(site, !!usable)
      .then((c) => {
        if (current) setRows(c);
      })
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoadingSite(null));
    return () => { current = false; };
  }, [site]);

  // Once the first tab is on screen, fetch the other competitor tabs in the background, so switching tabs is
  // instant (0.17, Phase 4). 0.19.1: ahead of the other screens' answers (you are on Tổng quan now), both
  // background slots. Stops when the page is left.
  const ready = rows !== null;
  useEffect(() => {
    if (!ready || !competitors.length) return;
    let stop = false;
    for (const s of ["", ...competitors]) {
      const hit = cache.get(s);
      if (hit && Date.now() - hit.at < FRESH_MS) continue;
      background(() => (stop ? null : loadTab(s, true)), { first: true }).catch(() => {});
    }
    return () => { stop = true; };
  }, [ready, competitors]);

  // Status counts for the bar, from the rows themselves (inside the chosen category / brand)
  const counts = useMemo(() => {
    const c = {};
    for (const r of rows || []) {
      if ((category && r.category !== category) || (brand && r.brand !== brand)) continue;
      c[r.status] = (c[r.status] || 0) + 1;
    }
    return c;
  }, [rows, category, brand]);

  // choices for the category / brand filters, biggest first ([] when the rows have none)
  const choices = (key) => {
    const n = {};
    for (const r of rows || []) if (r[key]) n[r[key]] = (n[r[key]] || 0) + 1;
    return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const categories = useMemo(() => choices("category"), [rows]);
  const brands = useMemo(() => choices("brand"), [rows]);

  const sites = useMemo(
    () => sortSites(new Set((rows || []).flatMap((r) => r.offers.map((o) => o.site)))), [rows]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = query.trim().toLowerCase();
    const out = rows.filter((r) =>
      (!group || GROUPS[group].includes(r.status)) &&
      (!status || r.status === status) &&
      (!flagged || r.flag) &&
      (!category || r.category === category) &&
      (!brand || r.brand === brand) &&
      (!pile || pileOf(sug?.by[r.smnet_id]) === pile) &&
      (!kind || kindsOf(sug?.by[r.smnet_id]).includes(kind)) &&
      (!q || `${r.code} ${r.smnet_title || ""} ${r.smnet_url}`.toLowerCase().includes(q)));
    // inside one pile: the biggest suggested change first
    if (pile || kind) out.sort((a, b) => Math.abs(sug.by[b.smnet_id].change_pct) - Math.abs(sug.by[a.smnet_id].change_pct));
    return out;
  }, [rows, group, status, query, flagged, category, brand, pile, kind, sug]);

  // how many suggestions per pile (inside the chosen category / brand)
  const pileCounts = useMemo(() => {
    const c = {};
    if (sug) for (const r of rows || []) {
      if ((category && r.category !== category) || (brand && r.brand !== brand)) continue;
      const p = pileOf(sug.by[r.smnet_id]);
      if (p) c[p] = (c[p] || 0) + 1;
    }
    return c;
  }, [rows, sug, category, brand]);

  // how many open suggestions of each kind (inside the chosen category / brand / pile)
  const kindCounts = useMemo(() => {
    const c = {};
    if (sug) for (const r of rows || []) {
      if ((category && r.category !== category) || (brand && r.brand !== brand)) continue;
      const s = sug.by[r.smnet_id];
      if (pile && pileOf(s) !== pile) continue;
      for (const k of kindsOf(s)) c[k] = (c[k] || 0) + 1;
    }
    return c;
  }, [rows, sug, category, brand, pile]);

  // a new filter starts at page 1 - except the filters restored from last time, which get their page back
  const sig = JSON.stringify([group, status, site, query, flagged, category, brand, pile, kind]);
  const lastSig = useRef(sig);
  const restorePage = useRef(saved ? saved.page || 0 : null);
  useEffect(() => {
    if (sig === lastSig.current) return;
    lastSig.current = sig;
    setPage(restorePage.current !== null && sig === saved.sig ? restorePage.current : 0);
    restorePage.current = null;
  }, [sig]);
  useEffect(() => {
    if (saved && restorePage.current !== null && !filterParams(params) && saved.params) return;   // not restored yet
    writeSaved({ site, group, status, query, flagged, page, params: filterParams(params), sig });
  }, [sig, page]);

  if (error) return <div className="wrap"><div className="notice">{t.loadError(error)}</div></div>;
  if (!rows) return <div className="wrap"><p className="empty">{t.loading}</p></div>;

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);                // fewer rows than last time: the last page
  const shown = filtered.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  const pickGroup = (g) => { setGroup(g); setStatus(""); };
  const isFiltered = group || status || query || flagged || category || brand || pile || kind;
  const hasSug = sug && Object.keys(sug.by).length > 0;
  const flaggedCount = (rows || []).filter((r) => r.flag).length;
  const clear = () => { setGroup(null); setStatus(""); setQuery(""); setFlagged(false); setParams({}); writeSaved(null); };

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="hero-top">
            <h1>{t.heroTitle}</h1>
            {competitors.length > 1 && (
              <div className="site-tabs" role="tablist">
                {["", ...competitors].map((x) => (
                  <button key={x} role="tab" aria-selected={site === x} onClick={() => setSite(x)}>
                    {x ? siteName(x) : t.anySite}
                  </button>
                ))}
              </div>
            )}
          </div>
          <PositionBar busy={loadingSite !== null} counts={counts} active={group} onPick={pickGroup} t={t} tolerance={TOLERANCE} />
        </div>
      </section>

      <div className="wrap">
        <div className="toolbar">
          <input className="search-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                 placeholder={t.searchPh} aria-label={t.searchPh} />
          {group === "na" && (
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t.seg.na}>
              <option value="">{t.seg.na}</option>
              {GROUPS.na.filter((s) => counts[s]).map((s) => (
                <option key={s} value={s}>{statusLabel(lang, s)} ({counts[s]})</option>
              ))}
            </select>
          )}
          {[["category", categories, category, t.anyCategory], ["brand", brands, brand, t.anyBrand]].map(
            ([key, list, value, all]) => list.length > 0 && (
              <select key={key} value={value} onChange={(e) => setParam(key, e.target.value)} aria-label={all}>
                <option value="">{all}</option>
                {value && !list.some(([v]) => v === value) && <option value={value}>{value}</option>}
                {list.map(([v, n]) => <option key={v} value={v}>{v} ({n})</option>)}
              </select>
            ))}
          {flaggedCount > 0 && (
            <label className="meta">
              <input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} />{" "}
              {t.onlyFlagged(flaggedCount)}
            </label>
          )}
          <span className="meta">
            {t.results(filtered.length)}
            {isFiltered && <> · <button className="link" onClick={clear}>{t.clearFilters}</button></>}
          </span>
          <button className="btn btn-dark btn-sm" onClick={() => downloadCsv(filtered, sites, lang, t, sug)}>{t.download}</button>
        </div>
        {hasSug && (
          <div className="tabs sug-tabs" role="group" aria-label={t.sug.label}>
            <span className="sug-label">{t.sug.label}</span>
            {PILES.filter((k) => pileCounts[k] || pile === k).map((k) => (
              <button key={k} className="chip" aria-pressed={pile === k} onClick={() => setParam("pile", pile === k ? "" : k)}>
                {t.sug.piles[k]}<span className="n">{pileCounts[k] || 0}</span>
              </button>
            ))}
          </div>
        )}
        {hasSug && (
          <div className="tabs sug-tabs" role="group" aria-label={t.sug.kindLabel}>
            <span className="sug-label">{t.sug.kindLabel}</span>
            {KINDS.map((k) => (
              <button key={k} className="chip" aria-pressed={kind === k} title={t.sug.kindHelp[k]}
                      onClick={() => setParam("kind", kind === k ? "" : k)}>
                {t.sug.kinds[k]}<span className="n">{kindCounts[k] || 0}</span>
              </button>
            ))}
          </div>
        )}

        <div className={`panel ${loadingSite !== null ? "busy" : ""}`} style={{ margin: hasSug ? "0 0 48px" : "20px 0 48px" }}
             aria-busy={loadingSite !== null}>
          <div className="table-scroll">
            <table className={`table ${hasSug ? "has-sug" : ""}`}>
              <thead>
                <tr>
                  <th>{t.colProduct}</th>
                  <th className="r">{t.colSmnet}</th>
                  <th className="r">{site ? siteName(site) : t.colCheapest}</th>
                  <th className="r">{t.colGap}</th>
                  <th>{t.colStatus}</th>
                  {hasSug && <><th className="r">{t.sug.col}</th><th /></>}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.smnet_id} className="row-link" tabIndex={0}
                      onMouseEnter={() => warmOnHover(paths.product(r.smnet_id))} onMouseLeave={hoverEnd}
                      onClick={() => navigate(`/products/${r.smnet_id}`)}
                      onKeyDown={(e) => e.key === "Enter" && navigate(`/products/${r.smnet_id}`)}>
                    <td>
                      <div className="pname" title={r.smnet_title || ""}>{r.smnet_title || slugTitle(r.smnet_url)}</div>
                      <span className="code">{r.code}</span>
                      {r.shop_edit && (
                        <span className="pill pill-amber" style={{ marginLeft: 6, height: 20, fontSize: 11 }}
                              title={t.shop.rowHelp(r.shop_edit, r.smnet_title_checked, r.category_checked)}>
                          {t.shop.edited}
                        </span>
                      )}
                    </td>
                    <td className="r num">
                      {r.smnet_price !== null ? <span className="price">{vnd(money(r.smnet_price))}</span> : <span className="sub">–</span>}
                      {r.smnet_price_checked != null && <div className="sub" title={t.sug.checkedHelp}>{t.sug.checked(vnd(money(r.smnet_price_checked)))}</div>}
                    </td>
                    <td className="r"><CompetitorCell row={r} showSite={!site} t={t} /></td>
                    <td className="r num">
                      {r.gap_pct !== null ? (
                        <>
                          <div className={`gap ${r.gap > 0 ? "up" : r.gap < 0 ? "down" : ""}`}>{pct(r.gap_pct)}</div>
                          <div className="sub">{r.gap > 0 ? "+" : ""}{vnd(money(r.gap))}</div>
                        </>
                      ) : <span className="sub">–</span>}
                    </td>
                    <td>
                      <StatusBadge status={r.status} />
                      {r.flag && <span className={`pill pill-${r.flag === "check" ? "amber" : "red"}`}
                                       title={t.flagHelp[r.flag]}> {t.flag[r.flag]}</span>}
                    </td>
                    {hasSug && <SuggestionCells r={r} s={sug.by[r.smnet_id]} t={t} writes={sug.writes} busy={busy === r.smnet_id}
                                                error={rowError[r.smnet_id]} act={act} />}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length === 0 && (
            <div className="empty">
              <p>{t.empty}</p>
              {isFiltered && <button className="btn btn-ghost btn-sm" onClick={clear}>{t.clearFilters}</button>}
            </div>
          )}
          {pages > 1 && (
            <div className="pager">
              <button className="btn btn-ghost btn-sm" disabled={at === 0} onClick={() => setPage(at - 1)}>{t.prev}</button>
              <span>{t.page(at + 1, pages)}</span>
              <button className="btn btn-ghost btn-sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>{t.next}</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
