// What a Georgian voice reads badly is caught in code: digits and Latin words in the narration come back to the model to be spelled out.
import { spokenTextIssue } from '../spokenText';

describe('spokenTextIssue', () => {
  it('accepts Georgian narration written in words', () => {
    expect(spokenTextIssue('ორი ათას ოცდაოთხი წელს ჯავასკრიპტში ცვლადი ერთი სახელია.', 'ka')).toBeNull();
  });
  it('flags digits in Georgian narration', () => {
    expect(spokenTextIssue('დაწერე 25 წელი', 'ka')).toMatch(/number in words/);
  });
  it('flags Latin words in Georgian narration, but not a lone letter', () => {
    expect(spokenTextIssue('გამოიყენე JavaScript-ში const', 'ka')).toMatch(/Georgian letters/);
    expect(spokenTextIssue('ვარიანტი A არის სწორი', 'ka')).toBeNull();
  });
  it('leaves other languages alone', () => {
    expect(spokenTextIssue('In 2024 use const.', 'en')).toBeNull();
  });
});
