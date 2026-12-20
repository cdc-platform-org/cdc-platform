// Photo to CNC DXF: what goes into the download .zip (DXF R2000, DXF R12, SVG, the server-rendered JPG, README).
// Pure helpers with no runtime imports, so `node --test` can run them (src/utils/__tests__/cncZipFiles.test.ts);
// the API client and the download live in services/cncDxfService.ts, the archive writer in ./zipStore.ts.
import type { ZipEntry } from './zipStore';

/** The subset of the generate answer (services/cncDxfService.ts CncFiles) the archive needs. */
export interface CncZipSource {
  dxf: string;
  dxfR12: string;
  svg: string;
  /** High-resolution JPG as base64 (no data: prefix); missing from an older server. */
  jpg?: string;
  filenames: { dxf: string; dxfR12: string; svg: string; jpg?: string };
}

export function base64ToBytes(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The JPG's name: the server's, or derived from the SVG's for an older answer. */
export function jpgFilename(files: CncZipSource): string {
  return files.filenames.jpg ?? files.filenames.svg.replace(/\.svg$/i, '.jpg');
}

/** A set cleaned up in the Pre-Flight editor: "-edited" before the version / extension, so it never overwrites the first download. */
export function editedFilenames(names: CncZipSource['filenames']): CncZipSource['filenames'] {
  const tag = (name: string) => name.replace(/(-R2000\.dxf|-R12\.dxf|\.[a-z0-9]+)$/i, '-edited$1');
  return { dxf: tag(names.dxf), dxfR12: tag(names.dxfR12), svg: tag(names.svg), ...(names.jpg ? { jpg: tag(names.jpg) } : {}) };
}

/** The .zip's entries in order; the JPG only when the server sent one. */
export function cncZipEntries(files: CncZipSource, readme: string): ZipEntry[] {
  return [
    { name: files.filenames.dxf, content: files.dxf },
    { name: files.filenames.dxfR12, content: files.dxfR12 },
    { name: files.filenames.svg, content: files.svg },
    ...(files.jpg ? [{ name: jpgFilename(files), content: base64ToBytes(files.jpg) }] : []),
    // CRLF so Windows Notepad shows the lines.
    { name: 'README.txt', content: readme.replace(/\r?\n/g, '\r\n') },
  ];
}
