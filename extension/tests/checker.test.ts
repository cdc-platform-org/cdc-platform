// Practice checker + common-mistake matching on snapshots of the Name Box / formula bar.
import { checkPractice, findMistake, normalizeCell, normalizeFormula } from '../src/practice/checker';
import { getLesson } from '../src/lessons';

const autosum = getLesson('excel-01-autosum')!.practice!;
const sumFormula = getLesson('excel-02-sum-formula')!.practice!;
const sort = getLesson('excel-04-sort')!.practice!;
const bold = getLesson('excel-03-bold-fill')!.practice!;

describe('normalizers', () => {
  it('formula: spaces, case and ; separator; quoted text untouched', () => {
    expect(normalizeFormula(' =sum( b1 : b3 ) ')).toBe('=SUM(B1:B3)');
    expect(normalizeFormula('=SUM(C2;C4)')).toBe('=SUM(C2,C4)');
    expect(normalizeFormula('=IF(A1>1,"Yes Sir","no")')).toBe('=IF(A1>1,"Yes Sir","no")');
  });
  it('cell: $ and case', () => {
    expect(normalizeCell(' $b$4 ')).toBe('B4');
    expect(normalizeCell(null)).toBeNull();
  });
});

describe('checkPractice', () => {
  it('passes the right formula, typed loosely', () => {
    expect(checkPractice(autosum.check, { selectedCell: 'B4', formulaBarText: '=sum(B1:B3)' }, autosum.commonMistakes)).toEqual({ status: 'pass' });
  });
  it('asks to select the right cell first', () => {
    expect(checkPractice(autosum.check, { selectedCell: 'A1', formulaBarText: '=SUM(B1:B3)' })).toEqual({ status: 'wrongCell', expectedCell: 'B4', selectedCell: 'A1' });
  });
  it('reports unreadable when the page boxes are not found', () => {
    expect(checkPractice(autosum.check, { selectedCell: null, formulaBarText: null })).toEqual({ status: 'unreadable' });
  });
  it('explains the circular range mistake', () => {
    const r = checkPractice(autosum.check, { selectedCell: 'B4', formulaBarText: '=SUM(B1:B4)' }, autosum.commonMistakes);
    expect(r.status).toBe('fail');
    expect(r.status === 'fail' && r.mistake?.explain.en).toMatch(/circular/);
  });
  it('explains comma-vs-colon (also with ; regional separator)', () => {
    const r = checkPractice(sumFormula.check, { selectedCell: 'C5', formulaBarText: '=SUM(C2;C4)' }, sumFormula.commonMistakes);
    expect(r.status === 'fail' && r.mistake?.explain.en).toMatch(/colon/);
  });
  it('explains a missing "="', () => {
    const r = checkPractice(sumFormula.check, { selectedCell: 'C5', formulaBarText: 'SUM(C2:C4)' }, sumFormula.commonMistakes);
    expect(r.status === 'fail' && r.mistake?.explain.en).toMatch(/"="/);
  });
  it('generic fail when no mistake matches', () => {
    const r = checkPractice(sumFormula.check, { selectedCell: 'C5', formulaBarText: '=AVERAGE(C2:C4)' }, sumFormula.commonMistakes);
    expect(r).toEqual({ status: 'fail', normalized: '=AVERAGE(C2:C4)', mistake: undefined });
  });
  it('cellValue is case-insensitive and explains a reversed sort', () => {
    expect(checkPractice(sort.check, { selectedCell: 'A2', formulaBarText: ' ana ' }, sort.commonMistakes)).toEqual({ status: 'pass' });
    const r = checkPractice(sort.check, { selectedCell: 'A2', formulaBarText: 'Nino' }, sort.commonMistakes);
    expect(r.status === 'fail' && r.mistake?.explain.en).toMatch(/Z to A/);
  });
  it('buttonPressed reads the toggle state', () => {
    expect(checkPractice(bold.check, { selectedCell: 'B1', formulaBarText: 'Price', buttonPressed: true })).toEqual({ status: 'pass' });
    expect(checkPractice(bold.check, { selectedCell: 'B1', formulaBarText: 'Price', buttonPressed: false }).status).toBe('fail');
    expect(checkPractice(bold.check, { selectedCell: 'B1', formulaBarText: 'Price', buttonPressed: null }).status).toBe('unreadable');
  });
  it('manual and elementExists', () => {
    expect(checkPractice({ type: 'manual' }, { selectedCell: null, formulaBarText: null })).toEqual({ status: 'manual' });
    const t = { type: 'elementExists' as const, target: { strategies: [{ kind: 'css' as const, value: 'x' }] } };
    expect(checkPractice(t, { selectedCell: null, formulaBarText: null, elementExists: true })).toEqual({ status: 'pass' });
  });
});

describe('findMistake', () => {
  it('skips broken regexes and returns the first hit', () => {
    const m = [
      { match: '(', explain: { ka: 'x', en: 'broken' } },
      { match: '^=SUM', explain: { ka: 'y', en: 'sum' } },
    ];
    expect(findMistake(m, '=SUM(A1)')?.explain.en).toBe('sum');
    expect(findMistake(m, '=MAX(A1)')).toBeUndefined();
  });
});
