/**
 * A small shell reader for the guard: turns a Bash or PowerShell command line into the simple
 * commands the shell would run — argv words with quotes removed, plus redirect targets — and digs
 * out nested commands ($(…), backticks, <(…), bash -c "…", pwsh -Command "…", cmd /c …, eval, iex,
 * find -exec). It is a speed bump against honest mistakes and prompt injection, not a complete shell
 * grammar. The rules that judge each command live in lib/guard-shell.mjs.
 */

const MAX_DEPTH = 4;
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const POWERSHELLS = new Set(['pwsh', 'powershell']);
const INTERPRETERS = new Set(['node', 'python', 'python3', 'py', 'perl', 'ruby', 'php', 'deno', 'bun', 'tsx', 'ts-node']);
const HEREDOC_WORD_RE = /^@@HEREDOC(\d+)@@$/;

/**
 * Cut heredoc bodies out of a bash command before it is tokenized, leaving a placeholder word.
 * A body is stdin DATA for most commands (`git commit -F- <<'EOF'`, `cat <<'EOF'` inside $(…)) and is
 * judged only when the command is a shell or an interpreter that runs it as code (see attachHeredocs).
 * Cutting first also keeps an apostrophe in a commit message from confusing the quote reader.
 */
export function extractHeredocs(text, bodies) {
  const re = /<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_][\w-]*))/g;
  let out = '';
  let i = 0;
  for (;;) {
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) return out + text.slice(i);
    if (text[m.index + 2] === '<' || text[m.index - 1] === '<') { out += text.slice(i, m.index + 2); i = m.index + 2; continue; } // <<< here-string
    const nl = text.indexOf('\n', m.index + m[0].length);
    if (nl < 0) return out + text.slice(i);
    const delim = m[2] ?? m[3] ?? m[4];
    const lines = [];
    let pos = nl + 1;
    let end = text.length;
    while (pos < text.length) {
      const eol = text.indexOf('\n', pos);
      const lineEnd = eol < 0 ? text.length : eol;
      const line = text.slice(pos, lineEnd).replace(/\r$/, '');
      if ((m[1] ? line.replace(/^\t+/, '') : line).trim() === delim) { end = lineEnd; break; }
      lines.push(line);
      pos = lineEnd + 1;
    }
    bodies.push({ body: lines.join('\n'), quoted: m[2] != null || m[3] != null });
    out += `${text.slice(i, m.index)}<< @@HEREDOC${bodies.length - 1}@@${text.slice(m.index + m[0].length, nl + 1)}`;
    i = Math.min(end + 1, text.length);
  }
}

function substitutionsIn(text) {
  const found = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '$' && text[i + 1] === '(') { const end = closeParen(text, i + 1); found.push(text.slice(i + 2, end)); i = end; }
    else if (text[i] === '`') { const end = indexOrEnd(text, '`', i + 1); found.push(text.slice(i + 1, end)); i = end; }
  }
  return found;
}

export function cmdName(word) {
  return String(word ?? '')
    .split(/[\\/]/)
    .pop()
    .toLowerCase()
    .replace(/\.(?:exe|cmd|bat|com)$/, '');
}

function closeParen(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "'") { const j = src.indexOf("'", i + 1); i = j < 0 ? src.length : j; continue; }
    if (c === '"') { const j = src.indexOf('"', i + 1); i = j < 0 ? src.length : j; continue; }
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return src.length;
}

function indexOrEnd(src, ch, from) {
  const j = src.indexOf(ch, from);
  return j < 0 ? src.length : j;
}

function decodePsEncoded(b64) {
  try {
    const text = Buffer.from(b64, 'base64').toString('utf16le');
    return /[\u0000-\u0008�]/.test(text) ? null : text;
  } catch {
    return null;
  }
}

/** Commands hidden inside one simple command: nested shells, eval/iex, find -exec. */
function nestedOf(argv, dialect) {
  const name = cmdName(argv[0]);
  const rest = argv.slice(1);
  if (['bash', 'sh', 'zsh', 'dash', 'ksh', 'git-bash'].includes(name)) {
    for (let k = 0; k < rest.length; k++) {
      if (/^-[a-z]*c[a-z]*$/i.test(rest[k])) return [{ text: rest[k + 1] ?? '', dialect: 'bash' }];
      if (!rest[k].startsWith('-')) break;
    }
    return [];
  }
  if (name === 'pwsh' || name === 'powershell') {
    for (let k = 0; k < rest.length; k++) {
      const a = rest[k];
      if (/^[-/](?:c|com|comm|comma|comman|command)$/i.test(a)) return [{ text: rest.slice(k + 1).join(' '), dialect: 'ps' }];
      if (/^[-/](?:e|ec|en|enc|encodedcommand|encoded\w*)$/i.test(a)) {
        const text = decodePsEncoded(rest[k + 1] ?? '');
        return [{ text: text ?? '__undecodable_encoded_command__', dialect: 'ps' }];
      }
      if (/^[-/](?:f|file)$/i.test(a)) return [];
      if (!/^[-/]/.test(a)) return /\.ps1$/i.test(a) ? [] : [{ text: rest.slice(k).join(' '), dialect: 'ps' }];
    }
    return [];
  }
  if (name === 'cmd') {
    const k = rest.findIndex((a) => /^\/[ck]$/i.test(a));
    return k >= 0 ? [{ text: rest.slice(k + 1).join(' '), dialect: 'ps' }] : [];
  }
  if (name === 'eval') return [{ text: rest.join(' '), dialect: 'bash' }];
  if (name === 'invoke-expression' || name === 'iex') return [{ text: rest.join(' '), dialect: 'ps' }];
  if (name === 'wsl') {
    const k = rest.findIndex((a) => a === '-e' || a === '--exec' || a === '--');
    return [{ text: (k >= 0 ? rest.slice(k + 1) : rest.filter((a) => !a.startsWith('-'))).join(' '), dialect: 'bash' }];
  }
  if (name === 'find') {
    const found = [];
    for (let k = 0; k < rest.length; k++) {
      if (/^-(?:exec|execdir|ok|okdir)$/.test(rest[k])) {
        const end = rest.findIndex((a, j) => j > k && (a === ';' || a === '+' || a === '\\;'));
        found.push({ argv: rest.slice(k + 1, end < 0 ? rest.length : end), dialect });
      }
    }
    return found;
  }
  return [];
}

/**
 * Parse a command line into simple commands: [{ argv, redirects: [{op, target}], dialect }].
 * Nested commands are appended to the same flat list.
 */
export function parse(text, dialect = 'bash', depth = 0, bodies = []) {
  const out = [];
  if (depth > MAX_DEPTH) return [{ argv: ['__too_deeply_nested__'], redirects: [], dialect }];
  const src = dialect === 'bash' ? extractHeredocs(String(text ?? ''), bodies) : String(text ?? '');
  const esc = dialect === 'bash' ? '\\' : '`';
  const nested = [];
  let argv = [];
  let redirects = [];
  let word = '';
  let inWord = false;
  let pending = null;

  const flushWord = () => {
    if (!inWord) return;
    if (pending) {
      redirects.push({ op: pending, target: word });
      pending = null;
    } else argv.push(word);
    word = '';
    inWord = false;
  };
  const endCommand = () => {
    flushWord();
    if (argv.length || redirects.length) out.push({ argv, redirects, dialect });
    argv = [];
    redirects = [];
    pending = null;
  };

  for (let i = 0; i < src.length; ) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '#' && !inWord) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === esc) {
      if (n === '\n') { i += 2; continue; }
      if (n === '\r' && src[i + 2] === '\n') { i += 3; continue; }
      word += n ?? '';
      inWord = true;
      i += 2;
      continue;
    }
    if (dialect === 'ps' && c === '@' && (n === "'" || n === '"') && /^\r?\n/.test(src.slice(i + 2, i + 4))) {
      const close = src.indexOf(`\n${n}@`, i + 2);
      const body = src.slice(i + 2, close < 0 ? src.length : close).replace(/^\r?\n/, '');
      if (n === '"') for (const m of body.matchAll(/\$\(([^)]*)\)/g)) nested.push(m[1]);
      word += body;
      inWord = true;
      i = close < 0 ? src.length : close + 3;
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      let s = '';
      for (; j < src.length; j++) {
        if (src[j] === "'") {
          if (dialect === 'ps' && src[j + 1] === "'") { s += "'"; j++; continue; }
          break;
        }
        s += src[j];
      }
      word += s;
      inWord = true;
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let s = '';
      for (; j < src.length && src[j] !== '"'; j++) {
        const d = src[j];
        if (d === esc && j + 1 < src.length) {
          if (dialect === 'bash' && !'$`"\\\n'.includes(src[j + 1])) { s += d; continue; }
          s += src[j + 1];
          j++;
          continue;
        }
        if (d === '$' && src[j + 1] === '(') {
          const end = closeParen(src, j + 1);
          nested.push(src.slice(j + 2, end));
          s += src.slice(j, end + 1);
          j = end;
          continue;
        }
        if (dialect === 'bash' && d === '`') {
          const end = indexOrEnd(src, '`', j + 1);
          nested.push(src.slice(j + 1, end));
          s += src.slice(j, end + 1);
          j = end;
          continue;
        }
        s += d;
      }
      word += s;
      inWord = true;
      i = j + 1;
      continue;
    }
    if (c === '$' && n === '(') {
      const end = closeParen(src, i + 1);
      nested.push(src.slice(i + 2, end));
      word += src.slice(i, end + 1);
      inWord = true;
      i = end + 1;
      continue;
    }
    if (c === '$' && n === '{') {
      const end = indexOrEnd(src, '}', i + 2);
      word += src.slice(i, end + 1);
      inWord = true;
      i = end + 1;
      continue;
    }
    if (dialect === 'bash' && c === '`') {
      const end = indexOrEnd(src, '`', i + 1);
      nested.push(src.slice(i + 1, end));
      word += src.slice(i, end + 1);
      inWord = true;
      i = end + 1;
      continue;
    }
    if (dialect === 'bash' && (c === '<' || c === '>') && n === '(') {
      flushWord();
      const end = closeParen(src, i + 1);
      nested.push(src.slice(i + 2, end));
      i = end + 1;
      continue;
    }
    if (c === '\n' || c === ';') { endCommand(); i++; continue; }
    if ((c === '&' && n === '&') || (c === '|' && n === '|')) { endCommand(); i += 2; continue; }
    if (c === '|') { endCommand(); i++; continue; }
    if (c === '&') {
      if (n === '>') {
        flushWord();
        pending = src[i + 2] === '>' ? '&>>' : '&>';
        i += pending.length;
        continue;
      }
      if (dialect === 'ps') { flushWord(); i++; continue; } // PowerShell call operator
      endCommand(); // bash background job
      i++;
      continue;
    }
    if (c === '>' || c === '<') {
      if (inWord && /^\d+$/.test(word)) { word = ''; inWord = false; } else flushWord();
      let op = c;
      i++;
      while (src[i] === '>' || src[i] === '<') op += src[i++];
      if (src[i] === '&') { i++; while (/[\d-]/.test(src[i] ?? '')) i++; continue; } // 2>&1, >&2
      if (op.startsWith('<<')) { if (src[i] === '-') i++; continue; } // heredoc / here-string: body stays as words
      pending = op;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { flushWord(); i++; continue; }
    if ((c === '(' || c === ')') && (dialect === 'bash' || !inWord)) { endCommand(); i++; continue; }
    if ((c === '{' || c === '}') && !inWord && /^[\s;]?$/.test(n ?? '')) { endCommand(); i++; continue; }
    word += c;
    inWord = true;
    i++;
  }
  endCommand();

  const extra = [];
  for (const cmd of out) {
    // heredoc bodies: code for shells and interpreters, stdin data for everything else
    const keep = [];
    for (const w of cmd.argv) {
      const h = w.match(HEREDOC_WORD_RE);
      if (!h) { keep.push(w); continue; }
      const { body, quoted } = bodies[Number(h[1])] ?? { body: '', quoted: true };
      const name = cmdName(keep[0]);
      if (SHELLS.has(name)) extra.push(...parse(body, 'bash', depth + 1, bodies));
      else if (POWERSHELLS.has(name)) extra.push(...parse(body, 'ps', depth + 1, bodies));
      else {
        if (INTERPRETERS.has(name)) keep.push(body);
        if (!quoted) for (const s of substitutionsIn(body)) extra.push(...parse(s, 'bash', depth + 1, bodies));
      }
    }
    cmd.argv = keep;
    for (const inner of nestedOf(cmd.argv, dialect)) {
      if (inner.argv) extra.push({ argv: inner.argv, redirects: [], dialect: inner.dialect });
      else extra.push(...parse(inner.text, inner.dialect, depth + 1, bodies));
    }
  }
  for (const inner of nested) extra.push(...parse(inner, dialect, depth + 1, bodies));
  return out.concat(extra);
}

const WRAPPERS = new Set(['env', 'command', 'builtin', 'exec', 'nohup', 'time', 'sudo', 'doas', 'xargs', 'nice', 'timeout', 'stdbuf', 'unbuffer', 'flock', 'call']);
const WRAPPER_VALUE_OPTS = new Set(['-I', '-n', '-P', '-u', '-g', '-L', '-s', '-d', '-E', '-a', '-k', '-C', '-o', '-i0', '--delimiter', '--max-args', '--max-procs', '--user', '--group', '--signal', '--kill-after']);

/** Strip leading VAR=value words and wrappers (env, sudo, xargs, timeout …) to reach the real command. */
export function unwrap(argv) {
  let a = [...argv];
  const assigns = [];
  let wrappedBy = null;
  for (let round = 0; round < 8 && a.length; round++) {
    while (a.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(a[0])) assigns.push(a.shift());
    if (!a.length) break;
    const name = cmdName(a[0]);
    if (!WRAPPERS.has(name)) break;
    wrappedBy = wrappedBy ?? name;
    a.shift();
    while (a.length && a[0].startsWith('-')) {
      const opt = a.shift();
      if (WRAPPER_VALUE_OPTS.has(opt) && a.length) a.shift();
    }
    if (name === 'timeout' && a.length && /^\d/.test(a[0])) a.shift();
    if (name === 'flock' && a.length) a.shift();
  }
  return { argv: a, assigns, wrappedBy };
}
