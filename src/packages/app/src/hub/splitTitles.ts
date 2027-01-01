export function splitTitles(text: string): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];
  const lines = text.split(/\r\n|\n|\r/);
  for (let i = 0; i < lines.length; i++) {
    const title = lines[i].trim();
    if (title.length === 0) {
      continue;
    }
    if (seen.has(title)) {
      continue;
    }
    seen.add(title);
    titles.push(title);
  }
  return titles;
}
