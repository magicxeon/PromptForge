export function episodeLabel(number: number | undefined, title: string) {
  if (number === undefined) return title;
  const name = title.replace(/^EP\s*\.?\s*\d+\b\s*[·:–—-]?\s*/i, "").trim();
  return name ? `EP${number} · ${name}` : `EP${number}`;
}
