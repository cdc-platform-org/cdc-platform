---
name: reflect
description: Self-improvement pass for the CDC agent harness — read recent history (git log, the auto-memory index, guard decisions, repeated fixes) for repeated friction, repeated manual steps and checks done by eye, and propose concrete improvements (a rule, skill, hook check, test or doc fix). Creates nothing without the owner's yes. Use every few sessions, after a repeated mistake, or when the owner asks what to improve.
argument-hint: "[optional focus]"
---

# /reflect — the harness improves itself, with the owner's consent

1. **Read the evidence**: `git log --oneline -40 azure/main` and the current branch; the auto-memory
   index (MEMORY.md) and the memories it points to; `~/.claude/cdc-hook-state/audit.log` (which guard
   rules fired — rule ids only); open TODOs in `docs/AGENT_HARNESS.md`.
2. **Find patterns**: the same bug fixed twice (→ a test or a hook check); the same multi-step
   instruction from the owner twice (→ a skill); a check done by eye that a script could do (→ a
   Stop-hook or pre-commit check); a guard rule that fires on harmless commands (→ narrow it, with a
   test); a stale fact in CLAUDE.md, ARCHITECTURE.md or PROJECT_CONTEXT.md (→ correction).
3. **Write each as a proposal**: change · why (evidence: commits, memory files) · cost/risk · how we
   will know it worked (a test or measurable signal if possible).
4. **Present the top 3** to the owner in Georgian, one or two sentences each, with your recommendation.
5. **Only after an explicit yes**: implement it on a branch — harness files are guarded (the owner
   approves each change) — add a test to `.claude/hooks/tests/` for any hook change, run
   `node --test ".claude/hooks/tests/*.test.mjs"`, then /ship. Record a "no" in memory with its reason
   so it is not proposed again.
