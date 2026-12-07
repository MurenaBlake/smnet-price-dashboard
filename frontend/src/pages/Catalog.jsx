import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, paths, show } from "../api.js";
import { siteName, vnd, pct, when } from "../format.js";
import { feature } from "../host.js";
import { useLang } from "../i18n.jsx";
import { useVat } from "../vat.jsx";

// SMNET's own catalog: duplicates, products in an odd category, numbers per category.
// Built by the price job (smnet-price-probe/scraper/wp_catalog.py, same rules as the Excel
// catalog report). Only suggestions to check: nothing on the shop is changed from here.
// Only inside WordPress (the plugin serves /catalog); the old Spring Boot API has no such data.

const PAGE = 30;
const fold = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").toLowerCase();

function Stock({ p, t }) {
  if (p.quote_only) return <span className="pill pill-amber">{t.cat.quote}</span>;
  if (p.in_stock === false) return <span className="pill pill-grey">{t.cat.oos}</span>;
  return null;
}

function ProductCell({ p, t }) {
  return (
    <>
      <div className="pname" title={p.name}>{p.name}</div>
      <span className="sub">
        {p.categories.join(" · ") || t.cat.noCategory}
        {" · "}<a href={p.url} target="_blank" rel="noreferrer">{t.cat.view} ↗</a>
        {p.edit_url && <>{" · "}<a href={p.edit_url} target="_top">{t.editProduct}</a></>}
        {p.smnet_id && <>{" · "}<Link to={`/products/${p.smnet_id}`}>{t.cat.compare}</Link></>}
      </span>
    </>
  );
}

// an SMNET price (without VAT) in the chosen VAT mode (0.20)
function Money({ v }) {
  const { money } = useVat();
  return vnd(money(v));
}

function Market({ p }) {
  const { money } = useVat();
  if (!p.cheapest_price) return <span className="sub">–</span>;
  return (
    <>
      <div className="num">{vnd(money(p.cheapest_price, "incl"))}</div>
      <span className="sub">{siteName(p.cheapest_site)} · <span className={`gap ${p.gap_pct > 0 ? "up" : p.gap_pct < 0 ? "down" : ""}`}>{pct(p.gap_pct)}</span></span>
    </>
  );
}

function Duplicates({ groups, query, t }) {
  const [only, setOnly] = useState("all");
  const [page, setPage] = useState(0);
  const q = fold(query);
  const shown = groups.filter((g) => (only === "all" || (only === "sure") === g.sure)
    && (!q || fold(g.code).includes(q) || g.items.some((p) => fold(p.name).includes(q))));
  useEffect(() => setPage(0), [only, query]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  return (
    <>
      <div className="tabs" style={{ marginTop: 12 }}>
        {["all", "sure", "check"].map((k) => (
          <button key={k} className="chip" aria-pressed={only === k} onClick={() => setOnly(k)}>
            {t.cat.dupFilter[k]}<span className="n">{k === "all" ? groups.length : groups.filter((g) => (k === "sure") === g.sure).length}</span>
          </button>
        ))}
      </div>
      <p className="sub" style={{ margin: "10px 2px" }}>{t.cat.dupHelp}</p>
      {shown.length === 0 ? <div className="panel"><p className="empty">{t.empty}</p></div>
        : shown.slice(page * PAGE, (page + 1) * PAGE).map((g) => (
          <div className="panel" key={g.group} style={{ marginBottom: 14 }}>
            <div className="panel-head">
              {t.cat.group} {g.group} · <span className="code">{g.code}</span>{" "}
              {g.sure ? <span className="pill pill-blue">{t.cat.sure}</span>
                : <span className="pill pill-amber">{t.cat.check}: {g.check_reason}</span>}
              {g.spread_pct !== null && <span className="sub"> · {t.cat.spread} {pct(g.spread_pct)}</span>}
            </div>
            <div className="table-scroll">
              <table className="table">
                <tbody>
                  {g.items.map((p) => (
                    <tr key={p.id}>
                      <td><ProductCell p={p} t={t} /></td>
                      <td className="r num">{p.price ? <span className="price"><Money v={p.price} /></span> : <span className="sub">–</span>}<div><Stock p={p} t={t} /></div></td>
                      <td className="r"><Market p={p} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      {pages > 1 && (
        <div className="pager">
          <button className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>{t.prev}</button>
          {page + 1} / {pages}
          <button className="btn btn-ghost btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>{t.next}</button>
        </div>
      )}
    </>
  );
}

function Odd({ rows, query, t }) {
  const q = fold(query);
  const shown = rows.filter((r) => !q || fold(r.product.name).includes(q) || fold(r.category).includes(q));
  return (
    <>
      <p className="sub" style={{ margin: "10px 2px" }}>{t.cat.oddHelp}</p>
      <div className="panel">
        {shown.length === 0 ? <p className="empty">{t.empty}</p> : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>{t.colProduct}</th><th>{t.cat.inCategory}</th><th className="r">{t.colSmnet}</th></tr></thead>
              <tbody>
                {shown.map((r, i) => (
                  <tr key={i}>
                    <td><ProductCell p={r.product} t={t} /></td>
                    <td>
                      <strong>{r.category}</strong>
                      <div className="sub">{t.cat.oddWhy(r.type, r.main_type, Math.round(r.main_share * 100), r.category_size)}</div>
                    </td>
                    <td className="r num">{r.product.price ? <Money v={r.product.price} /> : <Stock p={r.product} t={t} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function Categories({ rows, query, t }) {
  const [sort, setSort] = useState("products");
  const q = fold(query);
  const share = (r) => (r.products ? r.quote_only / r.products : 0);
  const shown = rows.filter((r) => !q || fold(r.category).includes(q))
    .sort((a, b) => (sort === "quote" ? share(b) - share(a) : 0) || b.products - a.products);
  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>{t.cat.category}</th>
              <th className="r"><button className="link" onClick={() => setSort("products")}>{t.cat.products}{sort === "products" ? " ↓" : ""}</button></th>
              <th className="r"><button className="link" onClick={() => setSort("quote")}>{t.cat.quote}{sort === "quote" ? " ↓" : ""}</button></th>
              <th className="r">{t.cat.oos}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.category}>
                <td>{r.category}</td>
                <td className="r num">{r.products.toLocaleString("vi-VN")}</td>
                <td className="r num">{r.quote_only.toLocaleString("vi-VN")} <span className="sub">({Math.round(share(r) * 100)}%)</span></td>
                <td className="r num">{r.out_of_stock || <span className="sub">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Duplicate cleanup (stage 4): per set of real duplicates keep one listing, hide the others
// (Draft + 301 redirect). Carried out per set, only where changes are allowed, with undo.
function Cleanup({ query, t, start }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [only, setOnly] = useState(start || "person");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(null);
  const [rowError, setRowError] = useState({});
  const load = () => api.cleanup().then(setData).catch((e) => setError(e.message));
  useEffect(() => show(paths.cleanup(), setData, setError), []);
  useEffect(() => setPage(0), [only, query]);
  if (error) return <div className="notice">{t.loadError(error)}</div>;
  if (!data) return <p className="empty">{t.loading}</p>;
  const q = fold(query);
  // person = a decision is needed (prices differ, categories...); auto = the weekly run hides these itself
  const FILTERS = {
    person: (s) => s.ready && !s.auto,
    auto: (s) => s.ready && !!s.auto,
    todo: (s) => s.ready,
    done: (s) => !!s.done,
    other: (s) => !s.ready && !s.done,
  };
  const shown = data.sets.filter((s) => FILTERS[only](s)
    && (!q || fold(s.code).includes(q) || [s.keep, ...s.hide].some((p) => fold(p.name).includes(q))));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const run = async (s, undo) => {
    if (!undo && !window.confirm(t.cat.cleanConfirm(s.keep.name, s.hide.length))) return;
    setBusy(s.set);
    setRowError((e) => ({ ...e, [s.set]: null }));
    try {
      if (undo) await api.undoCleanup(s.done.log_id);
      else await api.applyCleanup(s.keep.id, s.hide.map((h) => h.id));
      await load();
    } catch (e) {
      setRowError((x) => ({ ...x, [s.set]: e.message }));
    } finally {
      setBusy(null);
    }
  };
  const status = (p) => p.status && p.status !== "publish"
    ? <span className="pill pill-grey">{t.cat.status[p.status] || p.status}</span> : null;
  return (
    <>
      <div className={data.writes_enabled ? "panel" : "notice"} style={{ margin: "12px 0", padding: "12px 16px" }}>
        {data.writes_enabled ? t.cat.cleanOn(data.environment) : t.cat.cleanOff(data.environment)}
        {data.writes_enabled && data.pretty_links === false && <div style={{ marginTop: 6, color: "var(--red)", fontWeight: 600 }}>{t.cat.plainLinks}</div>}
      </div>
      <p className="sub" style={{ margin: "0 2px 10px" }}>{t.cat.cleanHelp}</p>
      <div className="tabs">
        {Object.keys(FILTERS).map((k) => (
          <button key={k} className="chip" aria-pressed={only === k} onClick={() => setOnly(k)}>
            {t.cat.cleanFilter[k]}<span className="n">{data.sets.filter(FILTERS[k]).length}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? <div className="panel" style={{ marginTop: 12 }}><p className="empty">{t.empty}</p></div>
        : shown.slice(page * PAGE, (page + 1) * PAGE).map((s) => (
          <div className="panel" key={s.set} style={{ margin: "12px 0" }}>
            <div className="panel-head" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span>{t.cat.set} {s.set} · <span className="code">{s.code}</span></span>
              {(s.hold || []).map((h) => <span key={h} className="pill pill-amber">{t.auto.setReasons[h] || h}</span>)}
              {s.notes.map((n) => <span key={n} className="pill pill-amber">{n}</span>)}
              {s.young_until && !s.done && (   /* 0.25.10: a copy under crawler_days old - the run skips this set until then */
                <span className="pill pill-grey">{t.cat.youngWait(s.young_until.slice(8, 10) + "-" + s.young_until.slice(5, 7))}</span>)}
              <span style={{ marginLeft: "auto" }}>
                {s.done ? (
                  <>
                    {s.done.swapped && <span className="pill pill-green" title={t.cat.swappedHelp}>{t.cat.swapped}</span>}{" "}
                    <span className="sub">{s.done.run_id ? t.price3.autoRun(s.done.run_id) + " · " + when(s.done.at) : t.cat.doneBy(s.done.user, when(s.done.at))} </span>
                    <button className="btn btn-ghost btn-sm" disabled={!data.writes_enabled || busy === s.set} aria-busy={busy === s.set} onClick={() => run(s, true)}>
                      {busy === s.set ? <><span className="spinner" aria-hidden="true" />{t.price3.undoing}</> : t.price3.undo}</button>
                  </>
                ) : (
                  <button className="btn btn-primary btn-sm" disabled={!data.writes_enabled || !s.ready || busy === s.set}
                          aria-busy={busy === s.set} onClick={() => run(s, false)}>
                    {busy === s.set ? <><span className="spinner" aria-hidden="true" />{t.price3.cleaning}</> : t.cat.cleanApply(s.hide.length)}</button>
                )}
              </span>
            </div>
            {rowError[s.set] && <div className="notice" style={{ margin: "8px 16px" }}>{rowError[s.set]}</div>}
            <div className="table-scroll">
              <table className="table">
                <tbody>
                  {/* 0.25.15: a swapped set shows the page the run really kept first */}
                  {[s.keep, ...s.hide].sort((a, b) => (b.id === s.done?.kept) - (a.id === s.done?.kept)).map((p, i) => (
                    <tr key={p.id}>
                      <td style={{ width: 150 }}>{i === 0
                        ? <span className="pill pill-green">{t.cat.keep}</span>
                        : <span className="pill pill-grey">{t.cat.hide}</span>} {status(p)}</td>
                      <td><ProductCell p={p} t={t} /></td>
                      <td className="r num">{p.price ? <span className="price"><Money v={p.price} /></span> : <span className="sub">–</span>}<div><Stock p={p} t={t} /></div></td>
                      <td className="r"><Market p={p} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      {pages > 1 && (
        <div className="pager">
          <button className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>{t.prev}</button>
          {page + 1} / {pages}
          <button className="btn btn-ghost btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>{t.next}</button>
        </div>
      )}
    </>
  );
}

// Edits made in this shop since the price job last looked (0.13, SMNET_PM_Changes): products
// added, renamed or moved to another category. Nothing to do here - the list empties itself
// once the weekly run has read those products; it is here so a person sees what is not in the
// price comparison yet, and why an automatic price change waits.
function ShopChanges({ query, t, onCount }) {
  const s = t.shop;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [only, setOnly] = useState("all");
  useEffect(() => show(paths.shopChanges(), (d) => { setData(d); onCount(d.items.length); }, setError), []);
  if (error) return <div className="notice" style={{ marginTop: 12 }}>{t.loadError(error)}</div>;
  if (!data) return <p className="empty">{t.loading}</p>;
  if (!data.ready) return <div className="notice" style={{ marginTop: 12 }}>{s.notReady}</div>;
  const q = fold(query);
  const shown = data.items.filter((i) => (only === "all" || i.what.includes(only) || (only === "copy" && i.copy_of?.length))
    && (!q || fold(`${i.title} ${i.title_before || ""} ${i.categories.join(" ")}`).includes(q)));
  return (
    <>
      <p className="sub" style={{ margin: "10px 2px" }}>{s.help(when(data.synced_at))}</p>
      <div className="tabs" style={{ marginTop: 4 }}>
        {["all", "new", "title", "category", ...(data.counts.copy ? ["copy"] : [])].map((k) => (
          <button key={k} className="chip" aria-pressed={only === k} onClick={() => setOnly(k)}>
            {s.filter[k]}<span className="n">{k === "all" ? data.items.length : data.counts[k]}</span>
          </button>
        ))}
      </div>
      <div className="panel" style={{ marginTop: 12 }}>
        {shown.length === 0 ? <p className="empty">{data.items.length ? t.empty : s.none}</p> : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>{t.colProduct}</th><th>{s.colWhat}</th><th>{s.colWhen}</th><th>{s.colNext}</th></tr></thead>
              <tbody>
                {shown.map((i) => (
                  <tr key={i.product_id}>
                    <td>
                      <div className="pname" title={i.title}>{i.title}</div>
                      {i.what.includes("title") && <div className="sub" title={i.title_before}>{s.was(i.title_before)}</div>}
                      <span className="sub">
                        <a href={i.url} target="_blank" rel="noreferrer">{t.cat.view} ↗</a>
                        {" · "}<a href={i.edit_url} target="_top">{t.editProduct}</a>
                        {i.smnet_id && <>{" · "}<Link to={`/products/${i.smnet_id}`}>{t.cat.compare}</Link></>}
                      </span>
                    </td>
                    <td>
                      {i.what.map((w) => <span key={w} className={`pill pill-${w === "new" ? "blue" : "amber"}`} style={{ marginRight: 6 }}>{s.what[w]}</span>)}
                      {i.copy_of?.length > 0 && <span className="pill pill-red" style={{ marginRight: 6 }}>{s.copyPill}</span>}
                      {i.copy_of?.length > 0 && (
                        <div className="sub" style={{ marginTop: 4 }}>
                          {s.copyOf}
                          {i.copy_of.map((c) => (
                            <div key={c.product_id}>
                              <a href={c.url} target="_blank" rel="noreferrer" title={c.title}>{c.title}</a>
                              {" · "}<a href={c.edit_url} target="_top">{t.editProduct}</a>
                              {" · "}{c.code}{c.new ? ` ${s.copyNew}` : ""}
                            </div>
                          ))}
                        </div>
                      )}
                      {i.what.includes("category") && (
                        <div className="sub">{s.cats(i.categories_before.join(", ") || "–", i.categories.join(", ") || "–")}</div>
                      )}
                    </td>
                    <td className="num">{when(i.changed_at)}</td>
                    <td className="sub">{i.copy_of?.length ? s.copyNext : s.next(i)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export default function Catalog() {
  const { t } = useLang();
  const [data, setData] = useState(null);
  const [groups, setGroups] = useState(null);
  const [error, setError] = useState(null);
  const [params] = useSearchParams();          // ?tab=cleanup&only=person from the Tự động page
  const [tab, setTab] = useState(params.get("tab") || "categories");   // 0.25.3: "Theo danh mục" first
  useEffect(() => { if (params.get("tab")) setTab(params.get("tab")); }, [params]);   // the menu badge links to ?tab=shop
  const [shopCount, setShopCount] = useState(null);
  useEffect(() => show(paths.shopChanges(), (d) => setShopCount(d.items.length), () => setShopCount(null)), []);
  const [query, setQuery] = useState("");

  // kept answers at once, refreshed quietly (0.18)
  useEffect(() => {
    const a = show(paths.catalog(), setData, setError);
    const b = show(paths.duplicates(), setGroups, setError);
    return () => { a(); b(); };
  }, []);

  const s = data?.summary;
  const counts = useMemo(() => ({ duplicates: groups?.length, odd: data?.odd.length, categories: data?.categories.length,
    cleanup: data?.summary?.cleanup_sets, shop: shopCount }), [data, groups, shopCount]);
  const tabs = ["categories", "shop", "duplicates", "odd", ...(feature("cleanup") ? ["cleanup"] : [])];

  if (error) return <div className="wrap"><div className="notice">{t.loadError(error)}</div></div>;
  if (data && !s) return <div className="wrap"><p className="empty">{t.cat.none}</p></div>;

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="page-head">
        <h1>{t.cat.title}</h1>
        {data && <span className="sub">{t.cat.asOf(data.fetched_at)}</span>}
      </div>

      <div className="tabs" role="tablist">
        {tabs.map((k) => (
          <button key={k} role="tab" className="chip" aria-pressed={tab === k} aria-selected={tab === k} onClick={() => setTab(k)}>
            {t.cat.tabs[k]}<span className="n">{counts[k] ?? "…"}</span>
          </button>
        ))}
        <input className="search-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
               placeholder={t.cat.search} style={{ marginLeft: "auto", maxWidth: 320, height: 34 }} />
      </div>

      {tab === "duplicates" && (groups ? <Duplicates groups={groups} query={query} t={t} /> : <p className="empty">{t.loading}</p>)}
      {tab === "odd" && (data ? <Odd rows={data.odd} query={query} t={t} /> : <p className="empty">{t.loading}</p>)}
      {tab === "categories" && (data ? <Categories rows={data.categories} query={query} t={t} /> : <p className="empty">{t.loading}</p>)}
      {tab === "cleanup" && <Cleanup query={query} t={t} start={params.get("only")} />}
      {tab === "shop" && <ShopChanges query={query} t={t} onCount={setShopCount} />}
    </div>
  );
}
