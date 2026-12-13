/**
 * Caption helpers: splits a slide's narration into caption lines (each spoken and shown on its own, so subtitle timing is exact)
 * and formats the .srt file. Drafting the plan is in draft.ts; rendering in render.ts.
 */
const MAX_CAPTION_CHARS = 110;

/**
 * Splits a script into caption lines: one per sentence, long sentences cut at a comma or space so that a caption
 * stays readable (two lines on screen). Each line is spoken and shown on its own, so subtitle timing is exact.
 */
export function splitCaptions(script: string): string[] {
  const out: string[] = [];
  for (const paragraph of script.replace(/\r/g, '').split(/\n{1,}/)) {
    const sentences = paragraph.match(/[^.!?។…]+(?:[.!?។…]+["')\]]*|$)/g) ?? [paragraph];
    for (const raw of sentences) {
      let rest = raw.replace(/\s+/g, ' ').trim();
      while (rest.length > MAX_CAPTION_CHARS) {
        const window = rest.slice(0, MAX_CAPTION_CHARS);
        const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));
        const at = cut > 40 ? cut + 1 : window.lastIndexOf(' ') > 40 ? window.lastIndexOf(' ') : MAX_CAPTION_CHARS;
        out.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) out.push(rest);
    }
  }
  return out.filter((line) => /[\p{L}\p{N}]/u.test(line));
}

export function formatSrt(cues: { start: number; end: number; text: string }[]): string {
  const ts = (s: number) => {
    const ms = Math.round(s * 1000);
    const p = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  return cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
}
