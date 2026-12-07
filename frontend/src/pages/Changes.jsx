import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { hoverEnd, paths, show, warmOnHover } from "../api.js";
import { siteName, slugTitle, sortSites, vnd, when } from "../format.js";
import { useLang } from "../i18n.jsx";
import { useVat } from "../vat.jsx";

// What changed between each product's last two checks (backend: changes.sql).
// The filter that matters most for pricing is "cheaper than SMNET now":
// a competitor whose new price is below SMNET's current price.

const PRICE = ["down", "up"];
const STOCK = ["out_of_stock", "back_in_stock"];
const QUOTE = ["no_price", "priced"];

// a competitor now sells cheaper than SMNET - compared without VAT (0.20): its price / f, f = 1 + VAT rate
const undercuts = (r, f = 1.08) =>
  r.site !== "smnet" && r.new_price !== null && r.smnet_price !== null && r.new_price / f < r.smnet_price;

const FILTERS = {
  all: () => true,
  undercut: (r, f) => undercuts(r, f),
  smnet: (r) => r.site === "smnet",
  price: (r) => PRICE.includes(r.kind),
  stock: (r) => STOCK.includes(r.kind),
  quote: (r) => QUOTE.includes(r.kind),
};

function Change({ r, t }) {
  if (STOCK.includes(r.kind) || QUOTE.includes(r.kind)) {
    const bad = r.kind === "out_of_stock" || r.kind === "no_price";
    return <span className={`pill ${bad ? "pill-grey" : "pill-blue"}`}>{t.kind[r.kind]}</span>;
  }
  return (
    <span className="chg num">
      {r.kind === "down" ? "↓" : "↑"} {r.change_pct > 0 ? "+" : ""}{String(r.change_pct).replace(".", ",")}%
    </span>
  );
}

export default function Changes() {
  const navigate = useNavigate();
  const { t } = useLang();
  const { money, bySite, rate } = useVat();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [days, setDays] = useState(8);
  const [filter, setFilter] = useState("all");
  const [site, setSite] = useState("");

  useEffect(() => {
    setRows(null);
    return show(paths.changes(days), setRows, setError);    // kept answer at once, refreshed quietly (0.18)
  }, [days]);

  const sites = useMemo(() => sortSites(new Set((rows || []).map((r) => r.site))), [rows]);
  const inSite = (rows || []).filter((r) => !site || r.site === site);
  const vf = 1 + rate / 100;
  const count = (f) => inSite.filter((r) => FILTERS[f](r, vf)).length;
  const shown = inSite.filter((r) => FILTERS[filter](r, vf));

  if (error) return <div className="wrap"><div className="notice">{t.loadError(error)}</div></div>;

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="page-head">
        <h1>{t.changesTitle}</h1>
        <select value={days} onChange={(e) => setDays(+e.target.value)} aria-label={t.changesPeriod}>
          <option value={8}>{t.changesWeek}</option>
          <option value={31}>{t.changesMonth}</option>
        </select>
      </div>

      <div className="tabs" role="tablist">
        {Object.keys(FILTERS).map((f) => (
          <button key={f} role="tab" className="chip" aria-pressed={filter === f} aria-selected={filter === f}
                  onClick={() => setFilter(f)}>
            {t.changeFilter[f]}<span className="n">{rows ? count(f) : "…"}</span>
          </button>
        ))}
        {sites.length > 1 && (
          <select className="chip-select" value={site} onChange={(e) => setSite(e.target.value)}
                  aria-label={t.anyShop}>
            <option value="">{t.anyShop}</option>
            {sites.map((s) => <option key={s} value={s}>{siteName(s)}</option>)}
          </select>
        )}
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        {!rows ? <p className="empty">{t.loading}</p> : shown.length === 0 ? (
          <p className="empty">{rows.length === 0 ? t.noChanges : t.empty}</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>{t.colProduct}</th>
                  <th className="r">{t.colBefore}</th>
                  <th className="r">{t.colNow}</th>
                  <th className="r">{t.colChange}</th>
                  <th className="r">{t.colSmnet}</th>
                  <th>{t.colWhen}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.listing_id} className="row-link" tabIndex={0}
                      onMouseEnter={() => warmOnHover(paths.product(r.smnet_id))} onMouseLeave={hoverEnd}
                      onClick={() => navigate(`/products/${r.smnet_id}`)}
                      onKeyDown={(e) => e.key === "Enter" && navigate(`/products/${r.smnet_id}`)}>
                    <td>
                      <div className="pname" title={r.title || ""}>{r.title || slugTitle(r.url)}</div>
                      <span className="sub">
                        <strong className={r.site === "smnet" ? "site-smnet" : ""}>{siteName(r.site)}</strong>
                        {r.code && <> · {r.code}</>}
                      </span>
                    </td>
                    <td className="r num sub">{r.old_price !== null ? vnd(money(r.old_price, bySite(r.site))) : "–"}</td>
                    <td className="r num">
                      {r.new_price !== null
                        ? <a href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                             className="price">{vnd(money(r.new_price, bySite(r.site)))}</a>
                        : <span className="sub">–</span>}
                    </td>
                    <td className="r"><Change r={r} t={t} /></td>
                    <td className="r num">
                      {r.site === "smnet" ? <span className="sub">–</span> : r.smnet_price !== null ? (
                        <>
                          <div>{vnd(money(r.smnet_price))}</div>
                          {undercuts(r, vf) && <span className="pill pill-red">{t.cheaperThanSmnet}</span>}
                        </>
                      ) : <span className="sub">{t.smnetQuote}</span>}
                    </td>
                    <td className="sub">{when(r.new_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
