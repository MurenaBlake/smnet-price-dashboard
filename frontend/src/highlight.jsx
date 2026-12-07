// Wrap every occurrence of a model code in <mark>, ignoring case and - _ . / spacing
export function highlight(text, code) {
  if (!text || !code) return text;
  const parts = code.split(/[-_.\s/]+/).filter(Boolean)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!parts.length) return text;
  const re = new RegExp(`(${parts.join("[-_.\\s/]*")})`, "ig");
  return text.split(re).map((piece, i) => (i % 2 ? <mark key={i} className="hit">{piece}</mark> : piece));
}
