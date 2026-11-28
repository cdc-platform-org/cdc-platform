// Aia knowledge: the fixed "the base is still being filled" sentence exists in every teaching language
// and obeys the same wording rules as everything else Aia says (no price, no offer, no web address).
import { SOURCE_LANGUAGE_CODES } from '../../../config/languageTeacher/languages';
import { findForbiddenCopy } from '../../../config/courseCopyStandards';
import { findWebAddress, hasForbiddenClaims } from '../../aiaDemo/claims';
import { KNOWLEDGE_GAP_MESSAGES, knowledgeGapMessage } from '../messages';

describe('knowledge gap message', () => {
  it('exists for every teaching language, no more and no fewer', () => {
    expect(Object.keys(KNOWLEDGE_GAP_MESSAGES).sort()).toEqual([...SOURCE_LANGUAGE_CODES].sort());
  });

  it.each(SOURCE_LANGUAGE_CODES)('%s: short enough to be spoken and free of prices, offers and web addresses', (code) => {
    const text = knowledgeGapMessage(code);
    expect(text.length).toBeGreaterThan(40);
    expect(text.length).toBeLessThanOrEqual(700); // the limit of one Aia line
    expect(hasForbiddenClaims(text)).toEqual([]);
    expect(findWebAddress(text)).toBeNull();
    expect(findForbiddenCopy(text, code)).toEqual([]);
    expect(text).not.toMatch(/\d/); // no numbers: nothing to be wrong about
  });

  it('falls back to English for an unknown language', () => {
    expect(knowledgeGapMessage('xx')).toBe(KNOWLEDGE_GAP_MESSAGES.en);
  });
});
