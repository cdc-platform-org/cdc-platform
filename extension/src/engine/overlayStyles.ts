/**
 * Styles for everything the tutor draws on an Office page. They live inside a Shadow DOM
 * root (overlayRoot.ts), so Office's CSS never reaches them and ours never leaks into Office.
 * Palette: CDC violet + cyan on a dark glass card; vector icons only (lucide).
 */
export const OVERLAY_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000;
  font-family: "Segoe UI Variable", "Segoe UI", "Noto Sans Georgian", "BPG Arial", system-ui, sans-serif;
  color: #F5F3FF; -webkit-font-smoothing: antialiased; }

/* Spotlight: one ring with a huge shadow dims everything else; pointer-events none = never blocks. */
.spot { position: fixed; border-radius: 10px; pointer-events: none; opacity: 0;
  box-shadow: 0 0 0 9999px rgba(12, 8, 28, 0.42), 0 0 0 2px #22D3EE, 0 0 22px 4px rgba(34, 211, 238, 0.55);
  transition: left .45s cubic-bezier(.2,.8,.2,1), top .45s cubic-bezier(.2,.8,.2,1), width .45s, height .45s, opacity .3s; }
.spot.on { opacity: 1; }

/* Hand pointer glides between targets, then taps. */
.hand { position: fixed; width: 44px; height: 44px; left: 0; top: 0; pointer-events: none; opacity: 0;
  transition: transform .85s cubic-bezier(.22,.9,.24,1), opacity .3s; filter: drop-shadow(0 6px 14px rgba(0,0,0,.45)); }
.hand.on { opacity: 1; }
.hand .glyph { width: 44px; height: 44px; color: #fff; display: grid; place-items: center;
  background: linear-gradient(135deg, #7C3AED, #4F46E5); border-radius: 50% 50% 50% 12px; border: 1.5px solid rgba(255,255,255,.7); }
.hand .glyph svg { width: 24px; height: 24px; transform: translate(1px, 1px); }
.hand.tap .glyph { animation: tap .9s ease-in-out infinite; }
.pulse { position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%;
  border: 2px solid #22D3EE; opacity: 0; }
.hand.tap .pulse { animation: pulse 1.4s ease-out infinite; }
@keyframes tap { 0%,100% { transform: scale(1); } 45% { transform: scale(.86) translate(-2px,-2px); } }
@keyframes pulse { 0% { transform: scale(.4); opacity: .95; } 100% { transform: scale(2.4); opacity: 0; } }

/* Card */
.card { position: fixed; width: 320px; max-width: calc(100vw - 24px); pointer-events: auto;
  background: rgba(22, 16, 46, 0.94); backdrop-filter: blur(14px) saturate(140%);
  border: 1px solid rgba(167, 139, 250, 0.35); border-radius: 18px; padding: 16px 16px 12px;
  box-shadow: 0 24px 60px rgba(8, 4, 24, .55), inset 0 1px 0 rgba(255,255,255,.06);
  transition: left .35s cubic-bezier(.2,.8,.2,1), top .35s cubic-bezier(.2,.8,.2,1); font-size: 14px; line-height: 1.5; }
.card.center { left: 50% !important; top: 50% !important; transform: translate(-50%, -50%); width: 380px; }
/* Steps with nothing to point at dock bottom-left, away from the cells the learner types in. */
.card.dock { left: 24px !important; top: auto !important; bottom: 24px; }
.card.shake { animation: shake .4s; }
@keyframes shake { 20%,60% { transform: translateX(-5px); } 40%,80% { transform: translateX(5px); } }
.card.center.shake { animation: none; }
.eyebrow { display: flex; align-items: center; gap: 8px; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #C4B5FD; }
.eyebrow .bar { flex: 1; height: 3px; background: rgba(255,255,255,.1); border-radius: 3px; overflow: hidden; }
.eyebrow .bar i { display: block; height: 100%; background: linear-gradient(90deg, #8B5CF6, #22D3EE); border-radius: 3px; transition: width .4s; }
.text { margin: 10px 0 8px; font-size: 15px; color: #FFFFFF; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; font-size: 12px;
  background: rgba(139, 92, 246, .18); border: 1px solid rgba(167,139,250,.35); color: #EDE9FE; }
.chip.key { background: rgba(34, 211, 238, .12); border-color: rgba(34,211,238,.4); color: #CFFAFE; font-family: ui-monospace, "Cascadia Code", monospace; }
.chip svg { width: 13px; height: 13px; }
.hint { margin: 0 0 10px; padding: 8px 10px; border-radius: 10px; font-size: 13px; color: #FDE68A;
  background: rgba(251, 191, 36, .1); border: 1px solid rgba(251,191,36,.3); display: flex; gap: 8px; }
.hint.ok { color: #A7F3D0; background: rgba(16,185,129,.12); border-color: rgba(16,185,129,.35); }
.hint svg { flex: none; width: 16px; height: 16px; margin-top: 2px; }
.row { display: flex; align-items: center; gap: 6px; }
.row .grow { flex: 1; }
.btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; padding: 7px 10px; border-radius: 10px;
  font-size: 13px; color: #DDD6FE; transition: background .15s, color .15s; }
.btn:hover { background: rgba(255,255,255,.08); color: #fff; }
.btn:focus-visible { outline: 2px solid #22D3EE; outline-offset: 1px; }
.btn.primary { background: linear-gradient(135deg, #7C3AED, #4F46E5); color: #fff; padding: 7px 14px; }
.btn.primary:hover { filter: brightness(1.12); }
.btn svg { width: 15px; height: 15px; }
.btn.icon { padding: 7px; }
.desc { font-size: 13px; color: #C4B5FD; margin: 0 0 10px; }

/* Corner help button + mini chat */
.fab { position: fixed; right: 20px; bottom: 20px; width: 52px; height: 52px; border-radius: 16px; pointer-events: auto; cursor: pointer;
  display: grid; place-items: center; color: #fff; border: 1px solid rgba(255,255,255,.35);
  background: linear-gradient(135deg, #7C3AED 0%, #4F46E5 55%, #0891B2 100%); box-shadow: 0 14px 34px rgba(76, 29, 149, .45); }
.fab:hover { transform: translateY(-1px); }
.fab svg { width: 24px; height: 24px; }
.chat { position: fixed; right: 20px; bottom: 84px; width: 340px; max-height: min(520px, calc(100vh - 120px)); display: flex; flex-direction: column;
  pointer-events: auto; background: rgba(22,16,46,.96); border: 1px solid rgba(167,139,250,.35); border-radius: 18px; overflow: hidden;
  box-shadow: 0 24px 60px rgba(8,4,24,.55); backdrop-filter: blur(14px); }
.chat header { display: flex; align-items: center; gap: 8px; padding: 12px 12px 10px 14px; border-bottom: 1px solid rgba(255,255,255,.08); font-weight: 600; }
.chat header svg { width: 18px; height: 18px; color: #22D3EE; }
.msgs { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.msg { max-width: 88%; padding: 8px 11px; border-radius: 14px; font-size: 13.5px; white-space: pre-wrap; }
.msg.me { align-self: flex-end; background: linear-gradient(135deg, #7C3AED, #4F46E5); color: #fff; border-bottom-right-radius: 4px; }
.msg.bot { align-self: flex-start; background: rgba(255,255,255,.07); color: #F5F3FF; border-bottom-left-radius: 4px; }
.msg .btn { margin-top: 6px; background: rgba(34,211,238,.14); color: #CFFAFE; }
.chat form { display: flex; gap: 6px; padding: 10px; border-top: 1px solid rgba(255,255,255,.08); }
.chat input { all: unset; flex: 1; padding: 8px 11px; border-radius: 10px; background: rgba(255,255,255,.07); color: #fff; font-size: 13.5px; }
.chat input::placeholder { color: #A78BFA; }
.note { font-size: 11px; color: #A78BFA; padding: 0 12px 8px; }
.msg .sources { display: flex; flex-wrap: wrap; gap: 3px 8px; margin-top: 6px; font-size: 11.5px; color: #C4B5FD; white-space: normal; }
.msg .sources a { display: inline-flex; align-items: center; gap: 3px; color: #67E8F9; text-decoration: none; }
.msg .sources a svg { width: 11px; height: 11px; }
.msg .rate { display: flex; gap: 4px; margin-top: 6px; font-size: 11.5px; color: #C4B5FD; }
.msg .rate .btn { margin-top: 0; }
@media (prefers-reduced-motion: reduce) { .hand, .spot, .card { transition: none; } .hand.tap .glyph, .hand.tap .pulse { animation: none; } }
`;
