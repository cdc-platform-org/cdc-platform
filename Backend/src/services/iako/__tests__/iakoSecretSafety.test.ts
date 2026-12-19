// redactIakoSecrets: what counts as a credential, and that private keys are cut from the first BEGIN line to the next END.
// The sample values are assembled here so that no credential-shaped string is stored in the repository.
import { redactIakoSecrets } from '../iakoSecretSafety';

const line = (edge: 'BEGIN' | 'END', kind = '') => `-----${edge} ${kind}${['PRIVATE', 'KEY'].join(' ')}-----`;

describe('redactIakoSecrets', () => {
  it('removes private keys, also when an unfinished one comes first, and leaves a lone BEGIN line alone', () => {
    const key = `${line('BEGIN', 'RSA ')}\nabc\n${line('END', 'RSA ')}`;
    expect(redactIakoSecrets(`a ${key} b ${key} c`).text.match(/abc/g)).toBeNull();
    const afterUnfinished = redactIakoSecrets(`a ${line('BEGIN')} first ${key} tail`).text;
    expect(afterUnfinished).not.toMatch(/first|abc/);
    expect(afterUnfinished).toMatch(/^a .* tail$/);
    expect(redactIakoSecrets(`${key} then ${line('BEGIN')} open`).text).toContain(`then ${line('BEGIN')} open`);
  });

  it('removes named values but keeps the name and the text around it', () => {
    for (const name of ['MY_API_KEY_2', 'password', 'DB_PASSWORD', 'პაროლი']) {
      const { text, redacted } = redactIakoSecrets(`set ${name} = "some value", then go on`);
      expect(redacted).toBe(true);
      expect(text).not.toContain('some value');
      expect(text).toMatch(new RegExp(`^set ${name} = .*, then go on$`));
    }
    const lesson = 'A password is a secret word; never share your token with anyone.';
    expect(redactIakoSecrets(lesson)).toEqual({ text: lesson, redacted: false });
  });
});
