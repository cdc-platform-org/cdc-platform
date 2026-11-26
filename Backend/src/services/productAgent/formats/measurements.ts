type Language = 'ka' | 'en';
type Frame = readonly [number, number];

/** Round only the displayed centimetres, never the print or crop dimensions. */
export function printMeasurement(lang: Language, widthIn: number, heightIn?: number): string {
  const inches = heightIn === undefined ? [widthIn] : [widthIn, heightIn];
  const cm = inches.map(value => Number((value * 2.54).toFixed(2)));
  return `${inches.join(' × ')} ${lang === 'ka' ? 'დიუმი' : 'in'} (${cm.join(' × ')} ${lang === 'ka' ? 'სმ' : 'cm'})`;
}

/** Native metric frames are separate options, not rounded equivalents of US frames. */
export function frameSizes(metric: string, imperial: Frame[]) {
  const list = (lang: Language) => [
    `${metric} ${lang === 'ka' ? 'სმ' : 'cm'}`,
    ...imperial.map(([w, h]) => printMeasurement(lang, w, h)),
  ].join('; ');
  return { fitsKa: list('ka'), fitsEn: list('en') };
}
