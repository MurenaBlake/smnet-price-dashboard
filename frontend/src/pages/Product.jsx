import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Line } from "react-chartjs-2";
import {
  CategoryScale, Chart as ChartJS, Legend, LinearScale, LineElement, PointElement, Tooltip,
} from "chart.js";
import { api, paths, show } from "../api.js";
import { feature } from "../host.js";
import { pct, siteName, siteStyle, slugTitle, sortSites, vnd, when } from "../format.js";
import { useLang } from "../i18n.jsx";
import { useVat } from "../vat.jsx";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);
ChartJS.defaults.font.family = "'Inter Variable', Inter, system-ui, sans-serif";
ChartJS.defaults.color = "#6a7c90";

function stockPill(v, t) {
  if (v === 1) return <span className="pill pill-green">{t.inStock}</span>;
  if (v === 0) return <span className="pill pill-red">{t.outOfStock}</span>;
  return <span className="pill pill-grey">{t.unknownStock}</span>;
}

// One line per site; stepped, because a price holds until the next check
function HistoryChart({ history }) {
  const { money, bySite, mode, rate } = useVat();
  const data = useMemo(() => {
    const times = [...new Set(history.map((h) => h.checked_at))].sort();
    const by = {};
    for (const h of history) (by[h.site] ||= {})[h.checked_at] = money(h.price, bySite(h.site));   // VAT switch (0.20)
    const order = sortSites(Object.keys(by));      // SMNET, then the boss's competitor order
    return {
      labels: times.map(when),
      datasets: order.filter((s) => by[s]).map((s) => ({
        label: siteName(s),
        data: times.map((x) => by[s][x] ?? null),
        borderColor: siteStyle(s).color,
        backgroundColor: siteStyle(s).color,
        pointStyle: siteStyle(s).point,
        borderWidth: s === "smnet" ? 3 : 2,
        spanGaps: true, stepped: true, pointRadius: s === "smnet" ? 4 : 5,
      })),
    };
  }, [history, mode, rate]);
  const options = {
    responsive: true, maintainAspectRatio: false,
    plugins: {
      legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 16 } },
      tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${vnd(c.parsed.y)}` } },
    },
    scales: {
      y: { grid: { color: "#eef3f7" }, ticks: { callback: (v) => `${(v / 1e6).toLocaleString("vi-VN")} tr` } },
      x: { grid: { display: false } },
    },
  };
  return <div style={{ height: 280 }}><Line data={data} options={options} /></div>;
}

// Pair a competitor page by hand (WordPress only): phones and anything without a model code.
// Queued in WordPress; the price job adds the pair at its next run (or push_to_wp.py) and
// checks that page's price in the weekly run.
function AddCompetitor({ p, t }) {
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState(p.pending_pairs || []);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.addPair(p.smnet_id, url.trim());
      setPending((x) => [...x, r]);
      setUrl("");
      setMsg({ ok: true, text: t.pair.queued(siteName(r.site)) });
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel" style={{ marginTop: 20, padding: "16px 20px" }}>
      <div className="caption">{t.pair.title}</div>
      <p className="sub" style={{ margin: "4px 0 10px" }}>{t.pair.help}</p>
      <form onSubmit={submit} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input className="search-input" type="url" required value={url} onChange={(e) => setUrl(e.target.value)}
               placeholder="https://fptshop.com.vn/…" style={{ flex: "1 1 360px", height: 38 }} />
        <button className="btn btn-primary btn-sm" disabled={busy || !url.trim()}>{t.pair.add}</button>
      </form>
      {msg && <div className={msg.ok ? "sub" : "notice"} style={{ marginTop: 10 }}>{msg.text}</div>}
      {pending.length > 0 && (
        <ul className="sub" style={{ margin: "10px 0 0", paddingLeft: 18 }}>
          {pending.map((x) => (
            <li key={x.id}>{siteName(x.site)} · <a href={x.url} target="_blank" rel="noreferrer">{x.url}</a> · {t.pair.waiting}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Product() {
  const { money, bySite, exOf } = useVat();
  const { id } = useParams();
  const { t } = useLang();
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => show(paths.product(id), setP, setError), [id]);

  if (error) return <div className="wrap"><div className="notice">{t.loadError(error)}</div></div>;
  if (!p) return <div className="wrap"><p className="empty">{t.loading}</p></div>;

  const quoteOnly = p.price === null && (p.warnings || "").startsWith("quote-only");
  // same rule as the dashboard: cheapest offer that has a price and is not out of stock
  const usable = p.offers.filter((o) => o.price && o.in_stock !== 0);
  const cheapest = usable.length ? usable.reduce((a, b) => (b.price < a.price ? b : a)) : null;
  // 0.20: compared without VAT (the competitor's price / (1 + rate)), like Tổng quan
  const gapPct = p.price && cheapest ? ((p.price - exOf(cheapest.price, cheapest.site)) / exOf(cheapest.price, cheapest.site)) * 100 : null;

  return (
    <div className="wrap" style={{ paddingTop: 20, paddingBottom: 48 }}>
      <Link to="/" className="crumb">← {t.back}</Link>
      <h1 className="page-title">{p.shop_edit?.what.includes("title") ? p.shop_edit.title : p.title || slugTitle(p.url)}</h1>
      {p.shop_edit && <p className="sub" style={{ margin: "-4px 0 10px" }}>{t.shop.productNote(p.shop_edit, when(p.shop_edit.changed_at))}</p>}
      <a href={p.url} target="_blank" rel="noreferrer" className="sub">{t.openSmnet} ↗</a>
      {p.edit_url && <>{" · "}<a href={p.edit_url} target="_top" className="sub">{t.editProduct}</a></>}

      <div className="grid-2">
        <div className="panel buy">
          <div className="caption">{t.priceNow}</div>
          <div className="big-price num">{quoteOnly ? t.quoteOnly : vnd(money(p.price))}</div>
          {p.shop_price != null && <div className="sub">{p.shop_price ? t.sug.shopNow(vnd(money(p.shop_price))) : t.sug.shopNoPrice}</div>}
          {p.list_price > p.price && <div className="price-del num">{vnd(money(p.list_price))}</div>}
          <div className="pills">
            {!quoteOnly && stockPill(p.in_stock, t)}
            {quoteOnly && <span className="pill pill-amber">{t.quoteOnly}</span>}
            <span className="pill pill-blue">{t.checkedAt} {when(p.checked_at)}</span>
          </div>
          {p.warnings && !quoteOnly && <div className="notice" style={{ margin: "14px 0 0", fontSize: 13 }}>{p.warnings}</div>}
          <div className="versus">
            <div className="caption">{t.cheapestComp}</div>
            {cheapest ? (
              <>
                <div className="row"><strong>{siteName(cheapest.site)}</strong><span className="comp-price num">{vnd(money(cheapest.price, "incl"))}</span></div>
                {gapPct !== null && (
                  <div className="row">
                    <span className="sub">{t.smnetIs}</span>
                    <span className={`gap num ${gapPct > 0 ? "up" : gapPct < 0 ? "down" : ""}`}>
                      {pct(gapPct)}
                    </span>
                  </div>
                )}
              </>
            ) : <div className="sub" style={{ marginTop: 6 }}>{t.noCompPrice}</div>}
          </div>
        </div>
        <div className="panel chart-box">
          <div className="caption" style={{ marginBottom: 8 }}>{t.history}</div>
          {p.history.length ? <HistoryChart history={p.history} /> : <p className="empty">{t.noHistory}</p>}
        </div>
      </div>

      <div className="panel" style={{ marginTop: 20 }}>
        <div className="panel-head">{t.competitors}</div>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr><th>{t.site}</th><th>{t.theirProduct}</th><th className="r">{t.price}</th>
                <th className="r">{t.vsSmnet}</th><th>{t.stock}</th><th>{t.notes}</th></tr>
            </thead>
            <tbody>
              {p.offers.map((o) => {
                const diff = p.price && o.price ? ((p.price - exOf(o.price, o.site)) / exOf(o.price, o.site)) * 100 : null;
                return (
                  <tr key={o.match_id}>
                    <td className="site">{siteName(o.site)}</td>
                    <td>
                      <a href={o.url} target="_blank" rel="noreferrer">{o.title || slugTitle(o.url)}</a>
                      <div><span className="code">{o.code}</span> <span className="sub">{when(o.checked_at)}</span></div>
                    </td>
                    <td className="r num">
                      <span className="comp-price">{vnd(money(o.price, "incl"))}</span>
                      {o.list_price > o.price && <div className="price-del">{vnd(money(o.list_price, "incl"))}</div>}
                    </td>
                    <td className={`r num gap ${diff > 0 ? "up" : diff < 0 ? "down" : ""}`}>
                      {pct(diff)}
                    </td>
                    <td>{stockPill(o.in_stock, t)}</td>
                    <td className="sub">{o.warnings}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {feature("manualPair") && <AddCompetitor p={p} t={t} />}

      <details className="raw">
        <summary>{t.allChecks(p.history.length)}</summary>
        <div className="panel" style={{ marginTop: 10 }}>
          <table className="table">
            <thead><tr><th>{t.time}</th><th>{t.site}</th><th className="r">{t.price}</th><th>{t.stock}</th><th>HTTP</th><th>{t.notes}</th></tr></thead>
            <tbody>
              {[...p.history].reverse().map((h, i) => (
                <tr key={i}><td className="num">{when(h.checked_at)}</td><td>{siteName(h.site)}</td>
                  <td className="r num">{vnd(money(h.price, bySite(h.site)))}</td><td>{stockPill(h.in_stock, t)}</td>
                  <td>{h.http_status}</td><td className="sub">{h.warnings}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
