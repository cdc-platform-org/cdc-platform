// Keep accidental credentials out of stored conversations, summaries and
// provider prompts. This is intentionally shared with knowledge ingestion, where a text can be a whole book: every pattern
// must stay linear on a hostile upload (no unbounded run that can start, or be split, at each of its own characters).
// From each BEGIN line to the next END line. Two searches instead of one lazy pattern: a text full of BEGIN lines without an
// END would make that pattern scan to the end of the text again and again.
const KEY_BEGIN = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g;
const KEY_END = /-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g;
function redactPrivateKeys(text: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    KEY_BEGIN.lastIndex = from;
    const begin = KEY_BEGIN.exec(text);
    if (!begin) break;
    KEY_END.lastIndex = KEY_BEGIN.lastIndex;
    if (!KEY_END.exec(text)) break;
    out += `${text.slice(from, begin.index)}[REDACTED PRIVATE KEY]`;
    from = KEY_END.lastIndex;
  }
  return out + text.slice(from);
}

export function redactIakoSecrets(input: string): { text: string; redacted: boolean } {
  const text = redactPrivateKeys(input)
    .replace(/\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[A-Za-z0-9_-]{25,}|sb_(?:secret|publishable)_[A-Za-z0-9_-]{16,})\b/g, '[REDACTED TOKEN]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,2048}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED TOKEN]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/-]{8,}/gi, '$1[REDACTED]')
    .replace(/((?:(?:API[_-]?KEY|SECRET|TOKEN|PASSWORD|PASSWD|DATABASE_URL|CONNECTION_STRING)[A-Za-z0-9_]{0,64}|პაროლი|ტოკენი)\s*(?:["']\s*)?[:=]\s*)(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s,;\r\n}]+)/gi, '$1[REDACTED]')
    .replace(/\b((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|https?):\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@');
  return { text, redacted: text !== input };
}
