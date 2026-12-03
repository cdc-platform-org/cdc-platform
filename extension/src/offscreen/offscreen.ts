/**
 * Offscreen document: plays pre-generated lesson narration (MV3 service workers cannot play
 * audio). Started by background/index.ts on the first Voice press. No speech synthesis here:
 * Georgian browser TTS is poor, so a step without an audio file simply has no Voice button.
 */
let audio: HTMLAudioElement | null = null;

chrome.runtime.onMessage.addListener((msg: { type?: string; url?: string }) => {
  if (msg.type !== 'offscreenPlay' || !msg.url) return false;
  audio?.pause();
  audio = new Audio(msg.url);
  void audio.play().catch(() => {});
  return false;
});
