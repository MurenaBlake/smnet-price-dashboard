import { createContext, useContext, useState } from "react";
import { useLang } from "./i18n.jsx";

// VAT (0.20). smnet.vn shows prices WITHOUT VAT, every competitor WITH VAT. The plugin and the price job
// compare both without VAT (competitor price / (1 + rate)); gaps, statuses and suggestions are the same
// whatever is shown. The switch in the header only changes how prices are SHOWN:
//   "ex"   (default) everything without VAT - SMNET's own price field, what "Áp dụng" writes
//   "incl" everything with VAT - what a customer pays
// The choice is kept in this browser (localStorage). The rate comes from /summary (the price job's rate).
//
// Every price on screen goes through money(value, basis):
//   basis "ex"    SMNET's prices, gaps, the price job's suggestions (all without VAT)
//   basis "incl"  a competitor's price as its own page shows it (with VAT)
// bySite(site) gives the basis of a raw checked price: "ex" for smnet, "incl" for every competitor.

const KEY = "smnet-pm-vat";
const VatContext = createContext(null);

export function VatProvider({ rate, children }) {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(KEY) === "incl" ? "incl" : "ex"; } catch { return "ex"; }
  });
  const change = (m) => {
    setMode(m);
    try { localStorage.setItem(KEY, m); } catch { /* private window: this visit only */ }
  };
  const r = rate ?? 8;
  const f = 1 + r / 100;
  const money = (v, basis = "ex") => {
    if (v === null || v === undefined) return v;
    if (mode === "incl") return Math.round(basis === "ex" ? v * f : v);
    return Math.round(basis === "incl" ? v / f : v);
  };
  const bySite = (site) => (site === "smnet" ? "ex" : "incl");
  const exOf = (v, site) => (v === null || v === undefined ? v : site === "smnet" ? v : Math.round(v / f));
  return (
    <VatContext.Provider value={{ mode, setMode: change, rate: r, money, bySite, exOf }}>{children}</VatContext.Provider>
  );
}

export const useVat = () => useContext(VatContext);

// The switch in the header: "Chưa VAT | Có VAT".
export function VatSwitch() {
  const { t } = useLang();
  const { mode, setMode, rate } = useVat();
  return (
    <span className="lang vat" role="group" aria-label={t.vat.label} title={t.vat.help(rate)}>
      <button aria-pressed={mode === "ex"} onClick={() => setMode("ex")}>{t.vat.ex}</button>
      <button aria-pressed={mode === "incl"} onClick={() => setMode("incl")}>{t.vat.incl}</button>
    </span>
  );
}
