import { pairedPrintCopy } from '../printCopy';

describe('physical sizes in customer copy', () => {
  it('adds the matching units to both axes in the requested language', () => {
    expect(pairedPrintCopy('Wrap 9.5x4 inches.')).toBe('Wrap 9.5 × 4 in (24.13 × 10.16 cm).');
    expect(pairedPrintCopy('ჩანთა 12×12 დიუმი.')).toBe('ჩანთა 12 × 12 დიუმი (30.48 × 30.48 სმ).');
    expect(pairedPrintCopy('12×12″', Infinity, 'ka')).toBe('12 × 12 დიუმი (30.48 × 30.48 სმ)');
  });

  it.each([
    '12 × 12 in (30.48 × 30.48 cm)', '30.48 × 30.48 cm (12 × 12 in)',
    '12 x 12 in, 30.48 x 30.48 cm', '2:3 and 3600 × 3600 px',
    'A set of 2 x 3 in the box', 'https://cdc.org.ge/12x12in', '2 x 3 x 4 inches',
  ])('preserves existing pairs, ratios and non-print text: %s', original => {
    expect(pairedPrintCopy(original)).toBe(original);
  });

  it('keeps a size together when a channel has a character limit', () => {
    expect(pairedPrintCopy('Tote 12x12 in for sale', 18)).toBe('Tote');
    const paired = pairedPrintCopy('Tote 12x12 in');
    expect(pairedPrintCopy(paired + ' for sale', paired.length)).toBe(paired);
    expect(pairedPrintCopy(paired)).toBe(paired);
  });
});
