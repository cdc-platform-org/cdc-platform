// Open-source components that ship inside CDC tools, with the licence notices their licences ask us to show.
// Used by /open-source-notices (pages/open-source-notices.tsx). Today: the Audio Studio (pages/dashboard/tools/audio-studio.tsx).
// Add a row here when a tool ships a new third-party library; versions are the exact ones pinned in Frontend/package.json.

export interface OpenSourceNotice {
  name: string;
  version: string;
  /** SPDX identifier. */
  license: string;
  url: string;
  usedKa: string;
  usedEn: string;
}

export const AUDIO_STUDIO_NOTICES: readonly OpenSourceNotice[] = [
  { name: 'LAME MP3 Encoder', version: '3.100', license: 'LGPL-2.0-or-later', url: 'https://lame.sourceforge.io/', usedKa: 'MP3 ფაილის შექმნა (WebAssembly-ად აგებული, უცვლელი)', usedEn: 'Creating MP3 files (built to WebAssembly, unmodified)' },
  { name: '@mediabunny/mp3-encoder', version: '1.66.5', license: 'MPL-2.0', url: 'https://github.com/Vanilagy/mediabunny/tree/main/packages/mp3-encoder', usedKa: 'LAME-ის ჩართვა Mediabunny-ში, ცალკე ფონურ პროცესში', usedEn: 'Runs LAME inside Mediabunny, in a separate background worker' },
  { name: 'Mediabunny', version: '1.66.5', license: 'MPL-2.0', url: 'https://github.com/Vanilagy/mediabunny', usedKa: 'აუდიო და ვიდეო ფაილების გახსნა და ხმის ამოღება', usedEn: 'Opening audio and video files and reading their sound' },
  { name: 'wavesurfer.js', version: '8.1.1', license: 'BSD-3-Clause', url: 'https://github.com/katspaugh/wavesurfer.js', usedKa: 'ხმის ტალღის ჩვენება და მონიშვნა', usedEn: 'Drawing the waveform and the selection' },
  { name: 'Signalsmith Stretch', version: '1.3.2', license: 'MIT', url: 'https://signalsmith-audio.co.uk/code/stretch/', usedKa: 'ტონალობის და სიჩქარის დამოუკიდებლად შეცვლა', usedEn: 'Changing pitch and speed independently' },
  { name: 'web-audio-beat-detector', version: '8.2.39', license: 'MIT', url: 'https://github.com/chrisguttandin/web-audio-beat-detector', usedKa: 'ტემპის (BPM) ამოცნობა', usedEn: 'Detecting the tempo (BPM)' },
];

export const LAME_NOTICE = {
  /** Where the unmodified LAME source and licence texts, and the rebuild steps, can be found. */
  sourceUrl: 'https://sourceforge.net/projects/lame/files/lame/3.100/',
  rebuildUrl: 'https://github.com/Vanilagy/mediabunny/tree/main/packages/mp3-encoder#building-and-development',
  licenseUrl: 'https://lame.sourceforge.io/license.txt',
  ka: 'MP3 ფაილებს ქმნის LAME 3.100 (GNU LGPL v2 ან უფრო ახალი). ის გამოიყენება უცვლელად და იტვირთება მხოლოდ პირველი MP3 გადმოწერისას, ცალკე ფონურ პროცესში. ორიგინალი კოდი, ლიცენზიის ტექსტი და თქვენი ცვლილებებით თავიდან აგების ინსტრუქცია ზემოთ მოცემულ ბმულებზეა.',
  en: 'MP3 files are created by LAME 3.100 (GNU LGPL v2 or later). It is used unmodified and is loaded only on the first MP3 export, in a separate background worker. The original source code, the licence text and the steps to rebuild it with your own changes are at the links above.',
} as const;
