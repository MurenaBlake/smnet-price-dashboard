import { useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes } from "react-router-dom";
import { api, paths, prefetch, preload } from "./api.js";
import { when } from "./format.js";
import { WP, feature } from "./host.js";
import { useLang } from "./i18n.jsx";
import { VatProvider, VatSwitch } from "./vat.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Product from "./pages/Product.jsx";
import Review from "./pages/Review.jsx";
import Changes from "./pages/Changes.jsx";
import Catalog from "./pages/Catalog.jsx";
import Auto from "./pages/Auto.jsx";

const LOGO = "https://smnet.vn/wp-content/themes/smnet-core/assets/images/logo-smnet.png";

const STALE_HOURS = 8 * 24;    // the job runs once a week; later than that, it has stopped

// "Cập nhật 02:00 15-11" with a coloured dot; words only when something is wrong.
function RunStatus({ run, lastCheck }) {
  const { t } = useLang();
  if (!run) {
    return lastCheck
      ? <span className="run-status" title={t.run.never}><span className="status-dot" />{t.run.label} {when(lastCheck)}</span>
      : null;
  }
  const at = run.finished_at || run.started_at;
  const age = (Date.now() - new Date(at.replace(" ", "T") + "Z")) / 36e5;
  const stale = run.status !== "running" && age > STALE_HOURS;
  const tone = stale ? "warning" : run.status;
  const word = stale ? t.run.stale : run.status === "ok" ? "" : t.run[run.status] || run.status;
  const s = run.summary || {};
  const title = [t.run.details(s), ...(s.problems || []), run.error].filter(Boolean).join("\n");
  return (
    <span className="run-status" title={title}>
      <span className={`status-dot ${tone}`} />
      {t.run.label} {when(at)}{word && ` · ${word}`}
    </span>
  );
}

function Logo() {
  const [failed, setFailed] = useState(false);
  return failed
    ? <span className="wordmark" aria-label="SMNET">smnet</span>
    : <img src={LOGO} alt="SMNET" onError={() => setFailed(true)} />;
}

export default function App() {
  const { t, lang, setLang } = useLang();
  const [pending, setPending] = useState(null);
  const [lastCheck, setLastCheck] = useState(null);
  const [lastRun, setLastRun] = useState(null);
  const [changes, setChanges] = useState(null);
  const [shopChanges, setShopChanges] = useState(null);
  const [vatRate, setVatRate] = useState(null);           // from /summary (0.20)

  // matches that need a person = sent back by the safety net (menu badge; the other waiting
  // pairs are simply not used), and the newest check time (top bar)
  const topBar = () => preload([paths.summary(), ...(feature("review") ? [paths.review("candidate", 1)] : [])]);
  // 0.25.15: asked while the app renders for the first time - before the first screen's own effects, which
  // otherwise ask for /summary alone first (Tổng quan did: 2 requests instead of 1)
  useState(topBar);
  const refresh = () => {
    // 0.25.14: the two answers the top bar needs in one request (api.summary / api.review then share it)
    topBar();
    if (feature("review")) {
      api.review("candidate", 1)
        .then((r) => setPending(r.counts.find((x) => x.status === "candidate")?.sent_back ?? 0))
        .catch(() => setPending(null));
    }
    api.summary()
      .then((s) => {
        setLastCheck(s.sites.map((x) => x.last_check).filter(Boolean).sort().pop() || null);
        setLastRun(s.lastRun || null);
        setChanges(s.changes ?? null);
        setShopChanges(s.shopChanges ?? null);
        setVatRate(s.vat?.rate ?? null);
      })
      .catch(() => setLastCheck(null));
  };
  useEffect(refresh, []);

  // 0.18: a few seconds after the first screen, the first answer of every other screen is fetched in
  // the background, one after another, so opening them is instant (cache.js explains the rest).
  // Must match what each screen asks for first (same text = same kept answer).
  useEffect(() => {
    const list = [
      paths.changes(8),
      ...(feature("review") ? [paths.review("candidate", 30, 0, "sent_back")] : []),
      ...(feature("pricing") ? [paths.suggestions()] : []),
      ...(feature("catalog") ? [paths.catalog(), paths.duplicates(), paths.shopChanges()] : []),
      ...(feature("cleanup") ? [paths.cleanup()] : []),
      ...(feature("auto") ? [paths.auto(), paths.priceChanges(), paths.access(), paths.mail()] : []),
    ];
    const timer = setTimeout(() => prefetch(list), 3000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <VatProvider rate={vatRate}>
      <header className="header">
        <div className="wrap">
          <NavLink to="/" className="logo" style={{ textDecoration: "none" }}>
            <Logo />
            <span className="product">Price<br />Monitor</span>
          </NavLink>
          <nav className="nav">
            <NavLink end to="/">{t.navOverview}</NavLink>
            <NavLink to="/changes">
              {t.navChanges}{changes ? <span className="count">{changes}</span> : null}
            </NavLink>
            {feature("review") && (
              <NavLink to="/review">
                {t.navReview}{pending ? <span className="count">{pending}</span> : null}
              </NavLink>
            )}
            {feature("catalog") && (
              <NavLink to={shopChanges ? "/catalog?tab=shop" : "/catalog"} title={shopChanges ? t.shop.badge(shopChanges) : undefined}>
                {t.navCatalog}{shopChanges ? <span className="count">{shopChanges}</span> : null}
              </NavLink>
            )}
            {feature("auto") && <NavLink to="/auto">{t.navAuto}</NavLink>}
          </nav>
          <span className="header-right">
            <RunStatus run={lastRun} lastCheck={lastCheck} />
            <VatSwitch />
            <span className="lang" role="group" aria-label="Language">
              <button aria-pressed={lang === "vi"} onClick={() => setLang("vi")}>VI</button>
              <button aria-pressed={lang === "en"} onClick={() => setLang("en")}>EN</button>
            </span>
          </span>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/products/:id" element={<Product />} />
        <Route path="/changes" element={<Changes />} />
        {feature("review") && <Route path="/review" element={<Review onChange={refresh} />} />}
        {feature("catalog") && <Route path="/catalog" element={<Catalog />} />}
        {/* Price suggestions are part of the Overview now (old links still work) */}
        <Route path="/pricing" element={<Navigate to="/?pile=person" replace />} />
        {feature("auto") && <Route path="/auto" element={<Auto />} />}
        <Route path="*" element={<div className="wrap"><p className="empty">404</p></div>} />
      </Routes>
    </VatProvider>
  );
}
