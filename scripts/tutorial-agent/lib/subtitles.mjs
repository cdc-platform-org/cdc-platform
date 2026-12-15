// SRT from the narration: each step's text is split into short cues timed across its audio clip by length.

function wrap(words, width) {
  const lines = [];
  for (const word of words) {
    const last = lines.length - 1;
    if (last >= 0 && `${lines[last]} ${word}`.length <= width) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** As few cues as `maxChars` allows, then the narrowest width that keeps that count, so no cue is a lone word. */
export function chunkText(text, maxChars) {
  const words = text.trim().split(/\s+/);
  const count = wrap(words, maxChars).length;
  let width = Math.ceil(words.join(' ').length / count);
  while (width < maxChars && wrap(words, width).length > count) width += 1;
  return wrap(words, width);
}

export function srtTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

/** @param {{text: string, at: number, duration: number}[]} segments */
export function buildSrt(segments, format) {
  const maxChars = format === '9:16' ? 40 : 72;
  const cues = [];
  for (const { text, at, duration } of segments) {
    const chunks = chunkText(text, maxChars);
    const total = chunks.reduce((n, c) => n + c.length, 0);
    let start = at;
    for (const chunk of chunks) {
      const end = start + (duration * chunk.length) / total;
      cues.push(`${cues.length + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${chunk}\n`);
      start = end;
    }
  }
  return cues.join('\n');
}
