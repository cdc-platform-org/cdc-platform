/**
 * The page the Code Studio preview iframe shows: the learner's HTML, CSS and JS in one document, plus a tiny console
 * bridge that runs first and forwards console.log / info / warn / error, uncaught errors and unhandled promise
 * rejections to the studio with postMessage. The iframe is sandboxed with `allow-scripts` only (opaque origin, no
 * access to the CDC page, cookies or storage), so the learner's code can only talk to the studio through these messages.
 * Each run carries a random token: messages from an older run (or anything else) are ignored by FrontendLab.tsx.
 */

export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error';
export interface ConsoleLine { level: ConsoleLevel; text: string }

/** The message shape the bridge sends. */
export interface BridgeMessage { cdcCodeStudio: 1; token: string; level: ConsoleLevel; text: string }

export const MAX_CONSOLE_LINES = 200;
const MAX_TEXT = 2000;

// A literal "</script" in the learner's code would close our wrapper tag early; "<\/script" means the same to JS.
const scriptSafe = (s: string) => s.replace(/<\/script/gi, '<\\/script');
const styleSafe = (s: string) => s.replace(/<\/style/gi, '<\\/style');

// JS_LINE is a placeholder for the line the learner's script starts on, so an error says "line 3" of THEIR JavaScript.
function bridge(token: string): string {
  return `(function(){
var T=${JSON.stringify(token)},J=JS_LINE;
function str(v){if(typeof v==='string')return v;if(v instanceof Error)return v.name+': '+v.message;try{var j=JSON.stringify(v);return j===undefined?String(v):j}catch(e){return String(v)}}
function send(l,a){try{var t=Array.prototype.map.call(a,str).join(' ');parent.postMessage({cdcCodeStudio:1,token:T,level:l,text:t.slice(0,${MAX_TEXT})},'*')}catch(e){}}
['log','info','warn','error'].forEach(function(l){var o=console[l];console[l]=function(){send(l,arguments);if(o)o.apply(console,arguments)}});
window.addEventListener('error',function(e){var n=e.lineno-J+1;send('error',[e.message+(e.lineno&&n>0?' (JavaScript line '+n+')':'')])});
window.addEventListener('unhandledrejection',function(e){send('error',['Unhandled promise rejection: '+str(e.reason)])});
})();`;
}

export function buildPreviewDoc(html: string, css: string, js: string, token: string): string {
  const head = (jsLine: number) =>
    `<!doctype html><html><head><meta charset="utf-8"><script>${bridge(token).replace('JS_LINE', String(jsLine))}<\/script><style>${styleSafe(css)}</style></head><body>${html}<script>`;
  // The number has no newline in it, so the line count of the prefix does not depend on it.
  const jsLine = head(0).split('\n').length;
  return `${head(jsLine)}${scriptSafe(js)}<\/script></body></html>`;
}

export function isBridgeMessage(data: unknown, token: string): data is BridgeMessage {
  const m = data as Partial<BridgeMessage> | null;
  return !!m && m.cdcCodeStudio === 1 && m.token === token && typeof m.text === 'string' && ['log', 'info', 'warn', 'error'].includes(m.level as string);
}

export const newRunToken = (): string => Math.random().toString(36).slice(2) + Date.now().toString(36);
