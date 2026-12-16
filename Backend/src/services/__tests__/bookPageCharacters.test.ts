import { isMentionedOnPage, pageCharactersPromptLines } from '../childrensBook/bookPageCharacters';
import { castPromptLine, BookCast } from '../childrensBook/bookCastService';

const bible = {
  name: 'ანდრია',
  siblings: [{ name: 'ნიკა', age: 7 }, { name: 'Mariam' }],
  extraCharacters: 'ბებია და ძაღლი რექსი',
};

describe('isMentionedOnPage', () => {
  it('matches an inflected Georgian name', () => {
    expect(isMentionedOnPage('ნიკა', 'ანდრიამ ნიკას დაუძახა')).toBe(true);
  });
  it('does not match a name that is absent', () => {
    expect(isMentionedOnPage('ნიკა', 'ანდრია ტყეში მიდის')).toBe(false);
  });
  it('keeps short Latin words exact', () => {
    expect(isMentionedOnPage('dog', 'He opened the door.')).toBe(false);
    expect(isMentionedOnPage('dog', 'The dog barked.')).toBe(true);
  });
  it('ignores filler words of a free-text description', () => {
    expect(isMentionedOnPage('a little friend with a hat', 'the sun rose with a smile')).toBe(false);
  });
});

describe('pageCharactersPromptLines', () => {
  it('shows only the sibling the page names', () => {
    const line = pageCharactersPromptLines(bible, 'ანდრია და ნიკა ბაღში თამაშობენ');
    expect(line).toContain('ნიკა');
    expect(line).not.toContain('Mariam');
    expect(line).not.toContain('ბებია');
  });
  it('shows the extra characters only on the page that names them', () => {
    expect(pageCharactersPromptLines(bible, 'ბებიამ ანდრიას ტკბილეული მისცა')).toContain('ბებია');
    expect(pageCharactersPromptLines(bible, 'ანდრია მარტო დადის')).not.toContain('ბებია');
  });
  it('tells the model nobody else is there when no other character is named', () => {
    const line = pageCharactersPromptLines(bible, 'ანდრია მარტო დადის');
    expect(line).toContain('only the main character');
    expect(line).not.toContain('ნიკა');
  });
  it('adds nothing for a book without other characters', () => {
    expect(pageCharactersPromptLines({}, 'any text')).toBe('');
  });
});

describe('castPromptLine on a page without the recurring characters', () => {
  it('forbids them instead of listing all of them', () => {
    const cast: BookCast = { characters: [{ name: 'Lumi', look: 'a lavender creature', pages: [4] }], sheetKey: 'k' };
    const line = castPromptLine(cast, 1, true);
    expect(line).not.toContain('lavender');
    expect(line).toContain('do not draw');
  });
});
