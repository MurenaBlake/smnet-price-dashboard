import { STATUS_TONE } from "./format.js";
import { statusLabel, useLang } from "./i18n.jsx";

export default function StatusBadge({ status }) {
  const { lang } = useLang();
  return <span className={`pill pill-${STATUS_TONE[status] || "grey"}`}>{statusLabel(lang, status)}</span>;
}
