import { georgianDative } from '../childrensBook/georgianDative';

describe('georgianDative', () => {
  it.each([
    ['ანდრია', 'ანდრიას'],
    ['ნინო', 'ნინოს'],
    ['ნიკა', 'ნიკას'],
    ['თორნიკე', 'თორნიკეს'],
    ['მარიამ', 'მარიამს'],
    ['ნიკოლოზი', 'ნიკოლოზს'],
    ['დავითი', 'დავითს'],
    ['გიორგი', 'გიორგის'],
    ['ნიკა ბერიძე', 'ნიკა ბერიძეს'],
    ['Andrea', 'Andrea-ს'],
    ['ანდრიას', 'ანდრიას'],
    ['', ''],
  ])('%s → %s', (input, expected) => expect(georgianDative(input)).toBe(expected));
});
