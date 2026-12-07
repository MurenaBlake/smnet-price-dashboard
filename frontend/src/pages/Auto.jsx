import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, paths, preload, show } from "../api.js";
import { overviewCache } from "../cache.js";
import { ruleRows, siteName, vnd, when } from "../format.js";
import { useLang } from "../i18n.jsx";
import { useVat } from "../vat.jsx";

// "Tự động": what the tool does by itself, what needs a person, what it leaves alone - for
// prices, matches and duplicates - and the automatic runs with undo. The plugin carries the
// automatic pile out (includes/class-auto.php): only on a local / staging shop, only while the
// switch here is on, once a week (weekly step 8, or the button).

const n = (v) => (v ?? 0).toLocaleString("vi-VN");

// Every price change the tool made, newest first - by hand (Overview > Apply) or by an automatic
// run - with undo for one change. Undoing one automatic change also tells the tool to leave
// that product alone from then on.
// 0.25.15 (2 Dec 2026, Khanh): the plugin sends the newest 500; the box searches ALL changes on the server
// (name, code, SKU, product id) and the line under the title says how many there are in all.
const listOf = (d) => (Array.isArray(d) ? { items: d, total: d.length, matched: d.length } : d);
function ChangeLog({ t, stamp }) {
  const { money } = useVat();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");            // the search the list on screen answers (after a short pause)
  const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState(null);      // 0.25.16 (Khanh, 3 Dec): the line being undone shows "working…"
  useEffect(() => { const id = setTimeout(() => setAsked(q.trim()), 350); return () => clearTimeout(id); }, [q]);
  useEffect(() => {
    setBusy(true);
    return show(paths.priceChanges(asked), (d) => { setData(listOf(d)); setBusy(false); },
                (e) => { setError(e); setBusy(false); });
  }, [stamp, asked]);
  const undo = async (id) => {
    setError(null);
    setUndoing(id);
    try {
      await api.undoChange(id); overviewCache.clear();
      setData(listOf(await api.priceChanges(asked)));
    } catch (e) { setError(e.message); } finally { setUndoing(null); }
  };
  if (!data) return error ? <div className="notice" style={{ marginTop: 16 }}>{error}</div> : null;
  const rows = data.items;
  const shown = all ? rows : rows.slice(0, 15);
  return (
    <div className="panel" id="auto-log" style={{ marginTop: 16, scrollMarginTop: 80 }}>
      <div className="panel-head">{t.auto.changes}</div>
      <div className="toolbar" style={{ padding: "10px 16px", margin: 0 }}>
        <input className="search-input" type="search" value={q} onChange={(e) => { setQ(e.target.value); setAll(false); }}
               placeholder={t.auto.logSearch} aria-label={t.auto.logSearch} />
        <span className="meta" aria-live="polite">
          {busy && <span className="spinner" aria-hidden="true" />}
          {asked ? t.auto.logFound(data.matched, rows.length) : t.auto.logShown(rows.length, data.total)}
        </span>
      </div>
      {error && <div className="notice">{error}</div>}
      {rows.length === 0 ? <p className="empty">{asked ? t.auto.logNone : t.price3.noLog}</p> : (
        <div className={`table-scroll ${busy ? "busy" : ""}`}>
          <table className="table">
            <thead><tr><th>{t.time}</th><th>{t.colProduct}</th><th className="r">{t.price3.before}</th>
              <th className="r">{t.price3.after}</th><th>{t.price3.by}</th><th /></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="num sub">{when(r.at)}</td>
                  <td><div className="pname">{r.title}</div><span className="sub">{[t.price3.kinds[r.kind] || r.kind, r.product_id ? `ID ${r.product_id}` : ""].filter(Boolean).join(" · ")}</span></td>
                  <td className="r num">{vnd(money(r.price_before))}</td>
                  <td className="r num"><strong>{vnd(money(r.price_after))}</strong></td>
                  <td className="sub">{r.run_id ? t.price3.autoRun(r.run_id) : r.user_login}</td>
                  <td className="r">{r.undone_at
                    ? <span className="pill pill-grey">{t.price3.undone} {when(r.undone_at)}</span>
                    : <button className="btn btn-ghost btn-sm" disabled={undoing !== null} aria-busy={undoing === r.id} onClick={() => undo(r.id)}>
                        {undoing === r.id ? <><span className="spinner" aria-hidden="true" />{t.price3.undoing}</> : t.price3.undo}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 15 && !all && (
        <div className="pager"><button className="btn btn-ghost btn-sm" onClick={() => setAll(true)}>{t.auto.showAll(rows.length)}</button></div>
      )}
    </div>
  );
}

function Card({ title, cols, note }) {
  return (
    <div className="panel auto-card">
      <div className="auto-title">{title}</div>
      <div className="auto-nums">
        {cols.map((c) => (
          <div key={c.label} className={`auto-num ${c.tone || ""}`}>
            {c.to ? <Link to={c.to}><b>{n(c.value)}</b></Link>
              : c.onClick ? <a href="#" onClick={(e) => { e.preventDefault(); c.onClick(); }}><b>{n(c.value)}</b></a>
              : <b>{n(c.value)}</b>}
            <span>{c.label}</span>
          </div>
        ))}
      </div>
      {note && <div className="sub auto-note">{note}</div>}
    </div>
  );
}

// The price tool's access key (0.14, includes/class-access.php). The tool signs in with it
// instead of an Application Password (Wordfence switches those off on smnet.vn). It only opens
// this plugin's routes; the key itself is shown once, right after "Tạo khoá".
function AccessKey({ t }) {
  const k = t.auto.access;
  const [st, setSt] = useState(null);
  const [fresh, setFresh] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => show(paths.access(), setSt, setError), []);
  const [saving, setSaving] = useState(false);         // "Saving…" while WordPress answers (0.19.1)
  const make = () => {
    if (st?.exists && !window.confirm(k.confirmNew)) return;
    setSaving(true);
    api.accessNew().then((r) => { setFresh(r); setSt(r); setCopied(false); }).catch((e) => setError(e.message))
      .finally(() => setSaving(false));
  };
  const revoke = () => {
    if (!window.confirm(k.confirmRevoke)) return;
    setSaving(true);
    api.accessRevoke().then((r) => { setSt(r); setFresh(null); }).catch((e) => setError(e.message))
      .finally(() => setSaving(false));
  };
  const config = fresh && JSON.stringify({ url: fresh.site.replace(/\/$/, ""), key: fresh.key,
                                           ...(fresh.rest_route ? { rest_route: true } : {}) }, null, 2);
  const copy = () => navigator.clipboard?.writeText(config).then(() => setCopied(true));
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <div className="panel-head">{k.title}</div>
      <div style={{ padding: "12px 18px 16px" }}>
        <p className="sub" style={{ margin: "0 0 10px" }}>{k.help}</p>
        {error && <div className="notice" style={{ marginBottom: 10 }}>{error}</div>}
        {st && (
          <p style={{ margin: "0 0 12px" }}>
            {st.exists ? k.exists(st.hint, when(st.created_at), st.created_by, st.last_used_at ? when(st.last_used_at) : null, st.last_ip)
              : k.none}
            {st.refused?.count > 0 && <><br /><span className="sub">{k.refused(st.refused.count, when(st.refused.last_at), st.refused.last_ip)}</span></>}
          </p>
        )}
        {fresh && (
          <div className="notice" style={{ marginBottom: 12 }}>
            <strong>{k.onceTitle}</strong> {k.once}
            <pre style={{ margin: "10px 0", padding: 12, background: "#fff", border: "1px solid var(--line)", borderRadius: 8,
                          whiteSpace: "pre-wrap", wordBreak: "break-all", fontSize: 13, color: "var(--ink)" }}>{config}</pre>
            <button className="btn btn-ghost btn-sm" onClick={copy}>{copied ? k.copied : k.copy}</button>
          </div>
        )}
        <span style={{ display: "inline-flex", gap: 8 }}>
          {saving ? <span className="sub"><span className="spinner" aria-hidden="true" />{t.auto.saving}</span> : <>
            <button className="btn btn-ghost btn-sm" onClick={make}>{st?.exists ? k.renew : k.create}</button>
            {st?.exists && <button className="btn btn-danger-ghost btn-sm" onClick={revoke}>{k.revoke}</button>}
          </>}
        </span>
      </div>
    </div>
  );
}

// 0.23: where the weekly summary and the alerts (safety brake) go. Sent by WordPress's own mailer.
function Mail({ t }) {
  const m = t.auto.mail;
  const [st, setSt] = useState(null);
  const [to, setTo] = useState("");
  const [weekly, setWeekly] = useState(true);
  const [alerts, setAlerts] = useState(true);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [saving, setSaving] = useState(false);
  const fill = (s) => { setSt(s); setTo((s.to || []).join(", ")); setWeekly(s.weekly); setAlerts(s.alerts); };
  useEffect(() => show(paths.mail(), fill, setError), []);
  const save = () => {
    setSaving(true); setError(null); setNote(null);
    api.mailSave({ to, weekly, alerts }).then((s) => { fill(s); setNote(m.saved); }).catch((e) => setError(e.message))
      .finally(() => setSaving(false));
  };
  const test = () => {
    setSaving(true); setError(null); setNote(null);
    api.mailTest().then((r) => { fill(r.state); setNote(r.ok ? m.sent(r.to.join(", ")) : m.failed(r.error)); })
      .catch((e) => setError(e.message)).finally(() => setSaving(false));
  };
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <div className="panel-head">{m.title}</div>
      <div style={{ padding: "12px 18px 16px" }}>
        <p className="sub" style={{ margin: "0 0 10px" }}>{m.help}</p>
        {error && <div className="notice" style={{ marginBottom: 10 }}>{error}</div>}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <input className="search" style={{ minWidth: 320, padding: "8px 14px", border: "1px solid var(--line)", borderRadius: 10, font: "inherit" }} value={to} placeholder={m.placeholder} onChange={(e) => setTo(e.target.value)} />
          <label className="sub"><input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} /> {m.weekly}</label>
          <label className="sub"><input type="checkbox" checked={alerts} onChange={(e) => setAlerts(e.target.checked)} /> {m.alerts}</label>
          {saving ? <span className="sub"><span className="spinner" aria-hidden="true" />{t.auto.saving}</span> : <>
            <button className="btn btn-ghost btn-sm" onClick={save}>{m.save}</button>
            <button className="btn btn-ghost btn-sm" disabled={!st?.to?.length} onClick={test}>{m.test}</button>
          </>}
        </div>
        {note && <p className="sub" style={{ margin: "10px 0 0" }}>{note}</p>}
        {st?.log?.length > 0 && (
          <ul className="sub" style={{ margin: "10px 0 0 18px" }}>
            {st.log.slice(0, 5).map((l, i) => (
              <li key={i}>{when(l.at)} · {m.kinds[l.kind] || l.kind} · {l.to.join(", ")} · {l.ok ? m.ok : m.failed(l.error)}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function Auto() {
  const { t, lang } = useLang();
  // 0.25.14: this screen's four answers in one request, asked before its parts ask one by one (runs once,
  // during the first render: before the parts' own effects)
  useState(() => preload([paths.auto(), paths.priceChanges(), paths.mail(), paths.access()]));
  const a = t.auto;
  const [st, setSt] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);          // {what: "run" | "undo", left, run}

  const load = () => api.auto().then(setSt).catch((e) => setError(e.message));
  useEffect(() => show(paths.auto(), setSt, setError), []);

  // the plugin works in small portions: keep asking until nothing is left
  const drive = async (what, first, next, run = null) => {
    setError(null);
    try {
      let left = first;
      setBusy({ what, left, run });
      while (left > 0) {
        const r = await next();
        if (r.remaining >= left) throw new Error(a.stuck);
        left = r.remaining;
        setBusy({ what, left, run });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      overviewCache.clear();           // prices changed: the Overview must load them again
      setBusy(null);
      load();
    }
  };
  const runNow = async () => {
    if (!window.confirm(a.confirmRun(st.next.prices, st.next.sets))) return;
    try {
      const b = await api.autoBegin();
      await drive("run", b.remaining, () => api.autoStep(b.run));
    } catch (e) {
      setError(e.message);
      load();
    }
  };
  const undo = (r) => {
    if (!window.confirm(a.confirmUndo(r.id))) return;
    drive("undo", Infinity, () => api.autoUndo(r.id), r.id);
  };
  // the switch: "Saving…" on the button until WordPress has answered (can take a few seconds, 0.19.1)
  const [saving, setSaving] = useState(false);
  const toggle = () => {
    setSaving(true);
    setError(null);
    api.autoSwitch(!st.enabled).then(setSt).catch((e) => setError(e.message)).finally(() => setSaving(false));
  };

  if (!st) return <div className="wrap">{error ? <div className="notice">{t.loadError(error)}</div> : <p className="empty">{t.loading}</p>}</div>;
  const d = st.plan.duplicates, m = st.plan.matches;   // 0.25.8: the price plan is on Tổng quan, not here
  const reasons = (r, names) => Object.entries(r || {}).map(([k, v]) => `${names[k] || k} ${n(v)}`).join(" · ");
  const lim = st.limits;
  const newest = st.runs.find((r) => !r.undone_at);
  // 0.25.9 (28 Nov, Khanh): "giá đã đổi" opens SMNET's own change log below, not the Thay đổi tab (competitors' changes)
  const toLog = () => document.getElementById("auto-log")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const lastRun = st.runs[0];                        // the newest run, undone or not (0.25.5)
  // 0.25.8 (27 Nov, Khanh): only what was DONE - the automatic runs not undone (of the newest 20 the page lists)
  const kept = st.runs.filter((r) => !r.undone_at && r.status !== "running");
  const donePrices = kept.reduce((t, r) => t + (r.summary?.prices?.applied || 0), 0);
  const doneSets = kept.reduce((t, r) => t + (r.summary?.sets?.hidden_sets || 0), 0);
  // 0.24.1: an "offline" site (could not be read this run) does not switch automatic changes off
  const stops = (st.brakes || []).filter((b) => b.code !== "offline");
  const offline = (st.brakes || []).filter((b) => b.code === "offline");
  const working = (b) => a.working[b.what](Number.isFinite(b.left) ? b.left : "…");
  // the notes of the next run (only while it can run): out-of-date suggestions, renamed products, parts that wait
  const notes = busy || !st.can_run ? [] : [
    ...(st.next.stale ? [a.staleLeftOut(st.next.stale)] : []),
    ...(st.next.renamed ? [a.renamedLeftOut(st.next.renamed)] : []),
    ...Object.entries(st.next.blocked || {}).filter(([, why]) => why === "too_soon" || why === "plan_too_old")
      .map(([k, why]) => (why === "plan_too_old" ? a.pricesOld(st.plan_age_days) : a.partWaits[k])),
  ];
  const brakeLine = (b) => b.code === "offline" ? (b.why === "refused" ? a.refusedLine(b.site, b.pages) : a.offlineLine(b.site, b.pct))
    : a.brakeLine(b.site, a.brakeCodes[b.code] || b.code, b.pct, b.pages);

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="page-head">
        <h1>{a.title}</h1>
        <span className="sub">{t.price3.asOf(st.plan.run_at ? when(st.plan.run_at) : null)}
          {st.versions && <> · {a.versions(st.versions.job, st.versions.plugin)}</>}</span>
        <span className="auto-actions">
          <span className={`pill pill-${st.enabled ? "green" : "grey"}`}>{st.enabled ? a.on : a.off}</span>
          <button className="btn btn-ghost btn-sm" disabled={!st.writes_enabled || !!busy || saving} onClick={toggle} aria-busy={saving}>
            {saving ? <><span className="spinner" aria-hidden="true" />{a.saving}</> : st.enabled ? a.turnOff : a.turnOn}
          </button>
          <button className="btn btn-primary btn-sm" disabled={!st.can_run || !!busy} onClick={runNow} aria-busy={busy?.what === "run"}>
            {busy?.what === "run" ? <><span className="spinner" aria-hidden="true" />{working(busy)}</> : a.runNow}</button>
        </span>
      </div>
      {!st.writes_enabled && <div className="notice" style={{ margin: "12px 0" }}>{a.writesOff(st.environment)}</div>}
      {error && <div className="notice" style={{ margin: "12px 0" }}>{error}</div>}
      {st.freshness?.stale && (   /* 0.25.11 (30 Nov 2026): the data is not this week's - say so before anything else */
        <div className="notice notice-amber" role="status" style={{ margin: "12px 0" }}>
          {st.freshness.kind === "failed"
            ? <>{a.staleFailed(when(st.freshness.failed_at), st.freshness.error || "?", st.freshness.synced_at ? when(st.freshness.synced_at) : "-")}
                {" "}<span className="sub">{a.staleFailedHelp}</span></>
            : st.freshness.synced_at
              ? <>{a.staleOld(when(st.freshness.synced_at), Math.round(st.freshness.age_days))} <span className="sub">{a.staleOldHelp}</span></>
              : a.staleNone}
        </div>
      )}
      <Mail t={t} />  {/* 0.24: at the top (Khanh: almost missed it at the bottom) */}
      {/* 0.21 (Phase 6): safety brakes - why automatic changes were switched off, and this plan's brakes */}
      {st.paused && !st.enabled && (
        <div className="notice" role="alert" style={{ margin: "12px 0" }}>
          {a.paused(when(st.paused.at))} <span className="sub">{a.pausedHelp}</span>
          <ul style={{ margin: "8px 0 0 18px" }}>
            {st.paused.brakes?.length
              ? st.paused.brakes.map((b, i) => <li key={i}>{brakeLine(b)}</li>)
              : (st.paused.reasons || []).map((x, i) => <li key={i}>{st.paused.by === "too_many" ? `${a.pausedTooMany} ${x}` : x}</li>)}
          </ul>
        </div>
      )}
      {stops.length > 0 && !(st.paused && !st.enabled) && (
        <div className="notice" style={{ margin: "12px 0" }}>
          {a.brakesNow}
          <ul style={{ margin: "8px 0 0 18px" }}>
            {stops.map((b, i) => <li key={i}>{brakeLine(b)}</li>)}
          </ul>
        </div>
      )}
      {offline.length > 0 && (   /* 0.24.1: a site that could not be read - not a brake that switches off */
        <div className="notice notice-amber" style={{ margin: "12px 0" }}>
          {a.offlineNow}
          <ul style={{ margin: "8px 0 0 18px" }}>
            {offline.map((b, i) => <li key={i}>{brakeLine(b)}</li>)}
          </ul>
        </div>
      )}
      {/* 1.0 (7 Dec 2026, Khanh): the next run, its notes, the rules and the dropped competitors as one table */}
      <div className="panel rules-panel">
        <table className="table rules"><tbody>
          <tr><th scope="row">{a.rowNext}</th>
            <td>{busy ? working(busy)
              : st.can_run ? a.ready(st.next.prices, st.next.sets)
                : (a.whyNot[st.why_not] || st.why_not) + (st.next_run_at ? ` ${a.nextAt(when(st.next_run_at))}` : "")}</td></tr>
          {notes.length > 0 && <tr><th scope="row">{a.rowNotes}</th><td>{notes.join(" · ")}</td></tr>}
          {ruleRows(lim, a.rules).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
          {(st.dropped || []).map((d) => (   /* 0.25.12: competitors taken out of the tool (scraper/dropped.py) */
            <tr key={d.site}><th scope="row">{a.rowDropped}</th>
              <td>{siteName(d.site)}{(lang === "vi" && d.why_vi) || d.why ? ` – ${(lang === "vi" && d.why_vi) || d.why}` : ""}
                <div className="sub">{a.droppedNote}</div></td></tr>
          ))}
        </tbody></table>
      </div>

      {/* 0.25.8 (27 Nov, Khanh): only finished work - the last run, everything done and not undone, the pairs so far */}
      <div className="auto-cards">
        <Card title={a.lastRun}
              note={lastRun ? a.lastRunNote(lastRun.id, when(lastRun.started_at), a.source[lastRun.source] || lastRun.source,
                                            lastRun.undone_at ? when(lastRun.undone_at) : null) : a.noRuns}
              cols={lastRun ? [
                { label: a.changedPrices, value: lastRun.summary?.prices?.applied || 0, tone: lastRun.undone_at ? "" : "green", onClick: toLog },
                { label: a.hiddenSets, value: lastRun.summary?.sets?.hidden_sets || 0 }] : []} />
        <Card title={a.doneSoFar} note={[a.doneNote(kept.length), st.trash ? a.trashNote(n(st.trash.trashed), when(st.trash.at), st.trash.days) : ""]
                                          .filter(Boolean).join(" · ")} cols={[
          { label: a.changedPrices, value: donePrices, tone: "green", onClick: toLog },
          { label: a.hiddenSets, value: doneSets, tone: "green", to: "/catalog?tab=cleanup" }]} />
        <Card title={a.matchesSoFar} note={a.matchNote(m.auto_rejected)} cols={[
          { label: a.matchAuto, value: m.auto_approved, tone: "green", to: "/review?tab=auto" },
          { label: a.piles.person, value: m.sent_back, tone: "amber", to: "/review" },
          { label: a.piles.alone, value: m.waiting - m.sent_back, to: "/review?tab=candidate" }]} />
      </div>
      {d.republished_count > 0 && (
        <div className="notice" style={{ marginTop: 12 }}>
          <strong>{a.republished(d.republished_count)}</strong> <span className="sub">{a.republishedHelp}</span>
          <ul style={{ margin: "8px 0 0 18px" }}>
            {(d.republished || []).map((x) => (
              <li key={x.log_id}>{x.pages.map((pg) => `#${pg.id} ${pg.title}`).join(", ")} → #{x.keep_id} {x.keep_title} <span className="sub">({when(x.at)})</span></li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-head">{a.runs}</div>
        {st.runs.length === 0 ? <p className="empty">{a.noRuns}</p> : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>#</th><th>{t.time}</th><th>{a.by}</th><th className="r">{a.prices}</th>
                <th className="r">{a.duplicates}</th><th>{a.refused}</th><th /></tr></thead>
              <tbody>
                {st.runs.map((r) => {
                  const s = r.summary || {}, sp = s.prices || {}, sd = s.sets || {};
                  const ref = [reasons({ ...(sp.refused || {}), ...(sd.refused || {}) }, a.refusedWhy),
                    sp.stale ? a.staleLeftOut(sp.stale) : ""].filter(Boolean).join(" · ");
                  return (
                    <tr key={r.id}>
                      <td className="num">{r.id}</td>
                      <td className="num sub">{when(r.started_at)}</td>
                      <td className="sub">{a.source[r.source] || r.source}{r.user_login ? ` · ${r.user_login}` : ""}</td>
                      <td className="r num"><strong>{n(sp.applied)}</strong><div className="sub">↓ {n(sp.lowered)} · ↑ {n(sp.raised)}</div></td>
                      <td className="r num"><strong>{n(sd.hidden_sets)}</strong><div className="sub">{a.pages(sd.hidden_pages || 0)}</div></td>
                      <td className="sub">{ref || "–"}{s.stopped && <div>{a.stopped[s.stopped] || s.stopped}</div>}</td>
                      <td className="r" style={{ whiteSpace: "nowrap" }}>
                        {r.undone_at
                          ? <span className="pill pill-grey" title={s.undo ? a.undoResult(s.undo) : ""}>{t.price3.undone} {when(r.undone_at)}</span>
                          : busy?.what === "undo" && busy.run === r.id   /* 0.24.2: progress next to the button (Khanh, 23 Nov) */
                            ? <span className="pill pill-blue" role="status"><span className="spinner" aria-hidden="true" />{working(busy)}</span>
                          : r.status === "running" ? <span className="pill pill-blue">{a.runningNow}</span>
                          : <button className="btn btn-ghost btn-sm" disabled={!st.writes_enabled || !!busy || r.id !== newest?.id}
                                    title={r.id !== newest?.id ? a.newestFirst : ""} onClick={() => undo(r)}>{a.undoRun}</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ChangeLog t={t} stamp={st.runs.map((r) => `${r.id}${r.undone_at || r.status}`).join()} />
      <AccessKey t={t} />
    </div>
  );
}
