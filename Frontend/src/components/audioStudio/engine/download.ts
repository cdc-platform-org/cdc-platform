/**
 * Hands a finished file to the browser's download (an object URL from memory, nothing is uploaded) and builds a safe
 * file name from the original one. Not here: encoding (wav.ts, mp3.ts), rendering (exporter.ts).
 */

/** "My Song (live).mp3" -> "My Song (live)-cdc.wav" (or "-mix", "-karaoke" with `suffix`). Path characters and control characters are removed. */
export function exportFileName(originalName: string, extension: string, suffix = 'cdc'): string {
  const base = originalName.replace(/\.[^./\\]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'audio';
  return `${base}-${suffix}.${extension}`;
}

export function saveBytes(data: ArrayBuffer, fileName: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The download has started by the next tick; revoking later keeps slow disks and Safari happy.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
