// Competitors, in the order they are shown everywhere. Siêu Thị Viễn Thông comes
// first: it competes with most of SMNET's range (cameras, networking, robots).
export const SITE_NAMES = {
  smnet: "SMNET",
  sieuthivienthong: "Siêu Thị Viễn Thông",
  phongvu: "Phong Vũ",
  anphat: "An Phát",
  hacom: "Hacom",
  phucanh: "Phúc Anh",
  fptshop: "FPT Shop",
  tinhocngoisao: "Tin Học Ngôi Sao",
};
const SITE_ORDER = Object.keys(SITE_NAMES);
export const siteName = (s) => SITE_NAMES[s] || s;
const rank = (s) => (SITE_ORDER.includes(s) ? SITE_ORDER.indexOf(s) : 99);
export const sortSites = (sites) => [...sites].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

// One colour AND one marker shape per site, so lines stay apart even for colour-blind readers
// or in a black-and-white printout. Every site in SITE_NAMES above needs an entry here;
// a site missing from this list falls back to grey (that was the bug of 16 Nov: only the first
// three sites had a colour).
export const SITE_STYLE = {
  smnet: { color: "#00aeef", point: "circle" },
  sieuthivienthong: { color: "#d62728", point: "rect" },
  phongvu: { color: "#8e44ad", point: "triangle" },
  anphat: { color: "#2e9e44", point: "rectRot" },
  hacom: { color: "#f28e1c", point: "star" },
  phucanh: { color: "#1f4e9c", point: "crossRot" },
  fptshop: { color: "#8c564b", point: "rectRounded" },
  tinhocngoisao: { color: "#d4a20f", point: "cross" },
};
const OTHER_STYLE = { color: "#6a7c90", point: "circle" };
export const siteStyle = (s) => SITE_STYLE[s] || OTHER_STYLE;

export const vnd = (n) =>
  n === null || n === undefined ? "–" : `${Number(n).toLocaleString("vi-VN")} ₫`;

export const pct = (n) =>
  n === null || n === undefined ? "–" : `${n > 0 ? "+" : ""}${Number(n).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

// Times are stored in UTC ("2026-11-09 07:36:27"); show them in local time.
export const when = (ts) => {
  if (!ts) return "–";
  const d = new Date(ts.replace(" ", "T") + "Z");
  return d.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
};

export const slug = (url) => (url || "").replace(/\/$/, "").split("/").pop();
// "laptop-asus-tuf-gaming-f16" -> "laptop asus tuf gaming f16" (SMNET names before the first check)
export const slugTitle = (url) =>
  slug(url).replace(/--s\d+$/, "").replace(/(-\d+)?\.html?$/, "").replace(/-/g, " ");

export const STATUS_TONE = {
  "SMNET more expensive": "red",
  "about equal": "grey",
  "SMNET cheaper": "green",
  "competitors out of stock": "blue",
  "no competitor price": "grey",
  "SMNET quote-only": "amber",
  "SMNET page error": "red",
  "SMNET not checked yet": "grey",
};
export const STATUSES = Object.keys(STATUS_TONE);
export const COMPARABLE = ["SMNET more expensive", "about equal", "SMNET cheaper"];

// 0.25.15 (1 Dec 2026, Khanh): the kind of change an open price suggestion is - the cases P1-P5 of the staging
// test - for the chips on Tổng quan. By the change as the screen shows it (one decimal): -20,0% is "≤20%".
// One suggestion can also be "only 1 competitor". One automatic run moves a price at most MAX_STEP %.
export const MAX_STEP = 20;
export const KINDS = ["upSmall", "upBig", "downSmall", "downBig", "one"];
export function kindsOf(s) {
  if (!s || s.state !== "open" || s.change_pct === null || s.change_pct === undefined) return [];
  const c = Math.round(s.change_pct * 10) / 10;
  const out = [];
  if (c > 0) out.push(c <= MAX_STEP ? "upSmall" : "upBig");
  if (c < 0) out.push(-c <= MAX_STEP ? "downSmall" : "downBig");
  if ((s.market || []).length === 1) out.push("one");
  return out;
}

// 1.0 (7 Dec 2026, Khanh): the rules on Tự động as a table, one rule per row: [[label, value], ...].
// w = the words of the current language (i18n.jsx auto.rules); a rule that is off (trash_days / crawler_days 0)
// has no row or no part.
export function ruleRows(l, w) {
  if (!l) return [];
  const lower = w.lower[1][String(l.allow_lower)] ?? w.lower[1][String(!!l.allow_lower)];
  const rows = [
    [w.step[0], w.step[1](l.step)],
    [w.perRun[0], w.perRun[1](l.max_prices)],
    [w.lower[0], lower],
    [w.sale[0], w.sale[1][l.allow_sale ? 1 : 0]],
    [w.planDays[0], w.planDays[1](l.max_plan_days ?? 3)],
    [w.minDays[0], w.minDays[1](l.min_days)],
    [w.sets[0], w.sets[1](l.max_sets) + (l.trash_days ? ` · ${w.sets[2](l.trash_days)}` : "")],
  ];
  if (l.crawler_days) rows.push([w.young[0], w.young[1](l.crawler_days)]);
  return rows;
}
