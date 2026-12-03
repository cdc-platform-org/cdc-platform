type Language = 'ka' | 'en';
type Frame = readonly [number, number];

/** Round only the displayed centimetres, never the print or crop dimensions. */
export function printMeasurement(lang: Language, widthIn: number, heightIn?: number): string {
  const inches = heightIn === undefined ? [widthIn] : [widthIn, heightIn];
  const cm = inches.map(value => Number((value * 2.54).toFixed(2)));
  return `${inches.join(' × ')} ${lang === 'ka' ? 'დიუმი' : 'in'} (${cm.join(' × ')} ${lang === 'ka' ? 'სმ' : 'cm'})`;
}

/** Native metric frames are separate options, not rounded equivalents of US frames. */
// `below300` = frames larger than the 300 DPI maximum (px / 300), listed with
// their real DPI so no copy promises a bigger 300 DPI print than the file holds.
export function frameSizes(metric: string, imperial: Frame[], below300?: { ka: string; en: string }) {
  const list = (lang: Language) => [
    `${metric} ${lang === 'ka' ? 'სმ' : 'cm'}`,
    ...imperial.map(([w, h]) => printMeasurement(lang, w, h)),
    ...(below300 ? [below300[lang]] : []),
  ].join('; ');
  return { fitsKa: list('ka'), fitsEn: list('en') };
}
