import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, paths, show } from "../api.js";
import { siteName, slugTitle, vnd, when } from "../format.js";
import { highlight } from "../highlight.jsx";
import { useLang } from "../i18n.jsx";

const PAGE_SIZE = 30;

export default function Review({ onChange }) {
  const { t } = useLang();
  // opens on "needs you": the waiting pairs the safety net sent back. ?tab=candidate / auto from the Tự động page
  const [params] = useSearchParams();
  const start = params.get("tab");
  const [tab, setTab] = useState(start === "auto" ? "approved" : "candidate");
  // ?tab=second opens "Thêm đối thủ thứ 2"
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [onlyAuto, setOnlyAuto] = useState(start === "auto");
  const [needs, setNeeds] = useState(!start);
  const [second, setSecond] = useState(start === "second");   // 0.25.1: pairs that add a 2nd competitor
  const [tick, setTick] = useState(0);            // sample tab: fetch the next pairs when the shown ones are judged
  const by = tab === "approved" && onlyAuto ? "auto" : tab === "candidate" && second ? "second"
    : tab === "candidate" && needs ? "sent_back" : "";

  useEffect(() => {
    setData(null);
    // kept answer at once, refreshed quietly (0.18); the sample tab always asks for the next pairs
    return show(paths.review(tab, PAGE_SIZE, tab === "sample" ? 0 : page * PAGE_SIZE, by), setData, setError,
                { fresh: tab === "sample" });
  }, [tab, page, by, tick]);
  useEffect(() => {
    if (tab === "sample" && data && data.items.length === 0 && (data.sample?.left ?? 0) > 0) setTick((n) => n + 1);
  }, [tab, data]);

  const decide = async (id, decision) => {
    setBusy(id);
    setError(null);
    try {
      await api.decide(id, decision);
      setData((d) => {
        const item = d.items.find((x) => x.id === id) || {};
        const was = item.status;                     // in the sample tab pairs have any status
        const sentBack = was === "candidate" && /^(safety net|rules 2 \()/.test(item.note || "");
        return {
          ...d,
          items: d.items.filter((x) => x.id !== id),
          sample: d.sample && { left: d.sample.left - ((item.sample && item.sample !== "second") || tab === "sample" ? 1 : 0) },
          second: d.second && { left: d.second.left - (item.sample === "second" && was === "candidate" ? 1 : 0) },
          counts: d.counts.map((c) => ({
            ...c, n: c.n + (c.status === decision ? 1 : 0) - (c.status === was ? 1 : 0),
            sent_back: c.sent_back - (c.status === was && sentBack ? 1 : 0),
          })).concat(d.counts.some((c) => c.status === decision) ? [] : [{ status: decision, n: 1, auto: 0, sent_back: 0 }]),
        };
      });
      onChange && onChange();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const count = (st) => data?.counts.find((c) => c.status === st)?.n ?? 0;
  const autoCount = data?.counts.find((c) => c.status === "approved")?.auto ?? 0;
  const needCount = data?.counts.find((c) => c.status === "candidate")?.sent_back ?? 0;
  const sampleLeft = data?.sample?.left ?? 0;
  const secondLeft = data?.second?.left ?? 0;
  const shown = tab === "sample" ? 0 : by === "auto" ? autoCount : by === "sent_back" ? needCount
    : by === "second" ? secondLeft : count(tab);
  // note from the nightly job, e.g. "variant: IPC-B121H-u vs IPC-B121H" -> "khác phiên bản — IPC-B121H-u vs IPC-B121H"
  const why = (note) => {
    if (!note || note === "not high confidence") return null;
    if (note === "competitor name not known yet") return { warn: false, text: t.noName };
    const rules2 = /^rules 2 \([^)]*\): /.exec(note);        // 0.23.1: sent back by match rules 2
    if (rules2) note = note.slice(rules2[0].length);
    const key = note.startsWith("safety net") ? "safety net"
      : note.includes(" item is ") ? "item"
      : note.includes(" is a spec") ? "spec"
      : note.split(":")[0].split(" (")[0];
    const detail = note.includes(":") ? note.slice(note.indexOf(":") + 1).trim()
      : note.includes("(") ? note.slice(note.indexOf("(") + 1, -1) : "";
    const far = /price ([\d,]+) vs (SMNET|other competitor) ([\d,]+) \((\d+)% apart\)/.exec(detail);
    const shownDetail = far
      ? t.farApart(vnd(+far[1].replace(/,/g, "")), far[2] === "SMNET" ? "SMNET" : t.otherCompetitor,
                   vnd(+far[3].replace(/,/g, "")), far[4])
      : detail;
    return { warn: key === "safety net" || !!rules2, text: [rules2 ? t.rules2 : null, t.why[key] || key, shownDetail].filter(Boolean).join(" — ") };
  };
  const reason = (r) => {
    const m = /^(\d+) SMNET products share/.exec(r || "");
    return m ? t.shareReason(m[1]) : (t.reason[r] || r);
  };

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="tabs" role="tablist">
        <button role="tab" className="chip" aria-pressed={by === "sent_back"} aria-selected={by === "sent_back"}
                onClick={() => { setTab("candidate"); setNeeds(true); setSecond(false); setOnlyAuto(false); setPage(0); }}>
          {t.needsYou}<span className="n">{data ? needCount : "…"}</span>
        </button>
        {/* 0.25.1: waiting pairs that give a one-competitor product its second competitor (price job: scraper/second.py) */}
        {(secondLeft > 0 || by === "second") && (
          <button role="tab" className="chip" aria-pressed={by === "second"} aria-selected={by === "second"}
                  onClick={() => { setTab("candidate"); setSecond(true); setNeeds(false); setOnlyAuto(false); setPage(0); }}>
            {t.second.tab}<span className="n">{data ? secondLeft : "…"}</span>
          </button>
        )}
        {/* the review sample (python catalog.py sample --new): shown while pairs are left to judge */}
        {(sampleLeft > 0 || tab === "sample") && (
          <button role="tab" className="chip" aria-pressed={tab === "sample"} aria-selected={tab === "sample"}
                  onClick={() => { setTab("sample"); setNeeds(false); setSecond(false); setOnlyAuto(false); setPage(0); }}>
            {t.sample.tab}<span className="n">{data ? sampleLeft : "…"}</span>
          </button>
        )}
        {["candidate", "approved", "rejected"].map((k) => {
          const on = tab === k && !by;
          return (
            <button key={k} role="tab" className="chip" aria-pressed={on} aria-selected={on}
                    onClick={() => { setTab(k); setNeeds(false); setSecond(false); setOnlyAuto(false); setPage(0); }}>
              {t.tabs[k]}<span className="n">{data ? count(k) : "…"}</span>
            </button>
          );
        })}
        {/* always visible: the part of "approved" that the nightly job decided */}
        <button role="tab" className="chip chip-sub" aria-pressed={by === "auto"} aria-selected={by === "auto"}
                onClick={() => { setTab("approved"); setNeeds(false); setSecond(false); setOnlyAuto(true); setPage(0); }}>
          {t.onlyAuto}<span className="n">{data ? autoCount : "…"}</span>
        </button>
        <details className="help">
          <summary>{t.help}</summary>
          {tab === "sample" && <p>{t.sample.intro}</p>}
          {by === "second" && <p>{t.second.intro}</p>}
          <p>{t.reviewIntro}</p>
          <p>{t.autoIntro}</p>
        </details>
      </div>

      {by === "second" && <p className="sub" style={{ margin: "8px 2px 12px" }}>{t.second.intro}</p>}
      {error && <div className="notice">{error}</div>}
      {!data ? <p className="empty">{t.loading}</p> : data.items.length === 0 ? (
        <div className="panel empty">{tab === "sample" ? t.sample.done : by === "auto" ? t.noAutoYet : by === "sent_back" ? t.nothingNeedsYou
          : by === "second" ? t.second.none : t.nothing}</div>
      ) : (
        <div className="pairs">
          {data.items.map((m) => (
            <article className="pair" key={m.id}>
              <div className="side">
                <div className="who smnet">{t.smnetSide}</div>
                <div className="title">{highlight(m.smnet_title || slugTitle(m.smnet_url), m.code)}</div>
                <div className="meta"><a href={m.smnet_url} target="_blank" rel="noreferrer" className="sub">{t.open}</a></div>
              </div>
              <div className="side">
                <div className="who">{siteName(m.competitor)}</div>
                <div className="title">{highlight(m.competitor_title || slugTitle(m.competitor_url), m.code)}</div>
                <div className="meta">
                  <span className="code">{m.code}</span>
                  {m.confidence !== "high" && <span className="pill pill-amber">{reason(m.reason)}</span>}
                  {m.decided_by === "auto" && m.status === "approved" && <span className="pill pill-blue">{t.autoBadge}</span>}
                  {m.sample && <span className="pill pill-grey">{t.sample.groups[m.sample] || m.sample}</span>}
                  <a href={m.competitor_url} target="_blank" rel="noreferrer" className="sub">{t.open}</a>
                </div>
                {m.status === "candidate" && why(m.note) && (
                  <div className={`why ${why(m.note).warn ? "warn" : ""}`}>
                    {why(m.note).warn ? t.sentBack : t.whyNotAuto}: {why(m.note).text}
                  </div>
                )}
              </div>
              <div className="actions">
                {(tab !== "approved" || m.sample) && (
                  <button className="btn btn-primary btn-sm" disabled={busy === m.id} onClick={() => decide(m.id, "approved")}>
                    ✓ {t.same}
                  </button>
                )}
                {tab !== "rejected" && (
                  <button className="btn btn-danger-ghost btn-sm" disabled={busy === m.id} onClick={() => decide(m.id, "rejected")}>
                    ✗ {t.different}
                  </button>
                )}
                {tab !== "candidate" && tab !== "sample" && (
                  <>
                    <button className="btn-link" disabled={busy === m.id} onClick={() => decide(m.id, "candidate")}>{t.undo}</button>
                    {m.decided_at && <span className="sub">{t.decided} {when(m.decided_at)}</span>}
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {data && shown > PAGE_SIZE && (
        <div className="pager" style={{ borderTop: 0 }}>
          <button className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>{t.prev}</button>
          <span>{t.page(page + 1, Math.ceil(shown / PAGE_SIZE))}</span>
          <button className="btn btn-ghost btn-sm" disabled={(page + 1) * PAGE_SIZE >= shown} onClick={() => setPage(page + 1)}>{t.next}</button>
        </div>
      )}
    </div>
  );
}
