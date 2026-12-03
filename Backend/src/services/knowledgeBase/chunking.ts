/**
 * Knowledge base - splitting a document row into retrieval chunks (pure, no I/O).
 * Exports: CHUNK_TARGET_CHARS, CHUNK_MAX_CHARS, splitIntoChunks, estimateTokens.
 *
 * An uploaded document is stored as rows of up to ~4000 characters (routes/admin/adminKnowledge.ts). For search
 * and for the excerpts Aia reads that is too coarse, so each row is cut again into chunks of about
 * CHUNK_TARGET_CHARS, on paragraph borders first, then sentence borders, and only then at a space.
 */
export const CHUNK_TARGET_CHARS = 1000;
export const CHUNK_MAX_CHARS = 1400;

const SENTENCE_END = /(?<=[.!?։។።])\s+/;

// A paragraph longer than the maximum: sentences, and a sentence longer than that is cut at a space.
function splitLongParagraph(paragraph: string): string[] {
  const pieces: string[] = [];
  let current = '';
  const push = () => {
    if (current.trim()) pieces.push(current.trim());
    current = '';
  };
  for (const sentence of paragraph.split(SENTENCE_END)) {
    if (sentence.length > CHUNK_MAX_CHARS) {
      push();
      let rest = sentence;
      while (rest.length > CHUNK_MAX_CHARS) {
        const cut = rest.lastIndexOf(' ', CHUNK_MAX_CHARS);
        const at = cut > CHUNK_MAX_CHARS / 2 ? cut : CHUNK_MAX_CHARS;
        pieces.push(rest.slice(0, at).trim());
        rest = rest.slice(at);
      }
      current = rest;
      continue;
    }
    if (current && current.length + sentence.length + 1 > CHUNK_TARGET_CHARS) push();
    current = current ? `${current} ${sentence}` : sentence;
  }
  push();
  return pieces.filter(Boolean);
}

export function splitIntoChunks(text: string): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  const push = () => {
    if (current) chunks.push(current);
    current = '';
  };
  for (const paragraph of paragraphs) {
    const parts = paragraph.length > CHUNK_MAX_CHARS ? splitLongParagraph(paragraph) : [paragraph];
    for (const part of parts) {
      if (current && current.length + part.length + 2 > CHUNK_TARGET_CHARS) push();
      current = current ? `${current}\n\n${part}` : part;
    }
  }
  push();
  return chunks;
}

/** A cautious token estimate (Georgian script costs about one token per two or three characters). */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 3));
}
