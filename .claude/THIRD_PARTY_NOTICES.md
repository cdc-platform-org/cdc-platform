# Third-party notices — agent harness

Parts of the CDC agent harness (`.claude/agents/*`, the guard / sentinel / gate ideas behind
`.claude/hooks/*`, `REVIEW.md`) are adapted from **agent-foundation-kit**
(https://github.com/tornikebolokadze1-cyber/agent-foundation-kit), studied 2026-11-21 at commit
`f4d7b77`. The hooks were rewritten for this repository (Node instead of Python, CDC-specific rules);
`.claude/hooks/lib/redact.mjs` ports the kit's `tools/redact.py` patterns to JavaScript (private-key block,
quoted secret values, decoy words, hidden characters, instruction-like phrases) and adds CDC ones (Azure app
settings, `NAME=value` lines, connection-string passwords).

The kit itself credits:
- `critic-correctness`, `critic-security`, `critic-quality` — adapted from kimi-atlas agents (MIT);
  the security critic's UNRESOLVED state also adapts cloudflare/security-audit-skill (MIT) and
  usestrix/strix (Apache-2.0).
- `refuter` — adapted from gentle-ai `review-refuter` (Apache-2.0). Changes: generalized to any claim,
  proxy-evidence rule added (by the kit); CDC-specific examples (here).
- the quoted-secret-value pattern in `tools/redact.py` — an idea from ECC `observe.sh` (MIT).

---

MIT License

Copyright (c) 2026 Tornike Bolokadze

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
