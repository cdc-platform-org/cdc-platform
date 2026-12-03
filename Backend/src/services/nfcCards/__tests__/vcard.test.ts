// vCard 3.0 contract for the NFC card "Save to Contacts" file: structure, escaping, 75-octet folding (Georgian text
// must never be split mid-character), photo embedding and header-safe file names.
import { buildVCard, escapeText, foldLine, normalizePhone, splitName, vcardContentDisposition, vcardFileName } from '../vcard';
import type { SocialLink } from '../socialLinks';

const unfold = (text: string) => text.replace(/\r\n /g, '');
const linksOf = (text: string) => unfold(text).split('\r\n').filter(Boolean);

const link = (kind: SocialLink['kind'], url: string, order = 0, title: string | null = null): SocialLink => ({ id: `l${order}`, kind, url, title, order });

const base = {
  fullName: 'Ia Tavdishvili',
  jobTitle: 'Co-founder and CEO of CDC',
  organization: 'Center of Digital Careers (CDC)',
  phone: '+995 551 14 14 11',
  email: 'contact@cdc.org.ge',
  websiteUrl: 'https://www.cdc.org.ge/en',
  socialLinks: [link('facebook', 'https://www.facebook.com/cdc.iakodigital'), link('linkedin', 'https://www.linkedin.com/in/someone/', 1)],
};

describe('buildVCard', () => {
  it('writes a CRLF-terminated vCard 3.0 with the core fields', () => {
    const text = buildVCard(base);
    expect(text.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\n')).toBe(true);
    expect(text.endsWith('END:VCARD\r\n')).toBe(true);
    expect(text).not.toMatch(/[^\r]\n/); // no bare LF anywhere
    const lines = linksOf(text);
    expect(lines).toContain('FN:Ia Tavdishvili');
    expect(lines).toContain('N:Tavdishvili;Ia;;;');
    expect(lines).toContain('ORG:Center of Digital Careers (CDC)');
    expect(lines).toContain('TITLE:Co-founder and CEO of CDC');
    expect(lines).toContain('TEL;TYPE=CELL,VOICE:+995551141411');
    expect(lines).toContain('EMAIL;TYPE=INTERNET,WORK:contact@cdc.org.ge');
    expect(lines).toContain('URL:https://www.cdc.org.ge/en');
  });

  it('adds social profiles as labelled URL items and skips empty optional fields', () => {
    const lines = linksOf(buildVCard({ ...base, phone: null, email: '', websiteUrl: null }));
    expect(lines).toContain('item1.URL:https://www.facebook.com/cdc.iakodigital');
    expect(lines).toContain('item1.X-ABLabel:Facebook');
    expect(lines).toContain('item2.URL:https://www.linkedin.com/in/someone/');
    expect(lines).toContain('item2.X-ABLabel:LinkedIn');
    expect(lines.some((l) => l.startsWith('TEL') || l.startsWith('EMAIL') || l.startsWith('URL:'))).toBe(false);
    expect(lines.some((l) => l.startsWith('PHOTO') || l.startsWith('NOTE'))).toBe(false);
  });

  it('uses the admin title as the label of a custom link', () => {
    const lines = linksOf(buildVCard({ ...base, socialLinks: [link('custom', 'https://example.org/x', 0, 'My portfolio')] }));
    expect(lines).toContain('item1.X-ABLabel:My portfolio');
  });

  it('saves WhatsApp as a second number only when it differs from the phone', () => {
    expect(linksOf(buildVCard({ ...base, whatsapp: '+995 551 14 14 11' })).some((l) => l.includes('WhatsApp'))).toBe(false);
    expect(linksOf(buildVCard({ ...base, whatsapp: '995 551 14 14 11' })).some((l) => l.includes('WhatsApp'))).toBe(false); // same number without the +
    const lines = linksOf(buildVCard({ ...base, whatsapp: '+995 599 00 00 00' }));
    expect(lines).toContain('item1.TEL;TYPE=CELL:+995599000000');
    expect(lines).toContain('item1.X-ABLabel:WhatsApp');
  });

  it('escapes commas, semicolons, backslashes and newlines in text values', () => {
    const lines = linksOf(buildVCard({ ...base, jobTitle: 'CEO, founder; speaker', bio: 'Line one\nLine two \\ end' }));
    expect(lines).toContain('TITLE:CEO\\, founder\\; speaker');
    expect(lines).toContain('NOTE:Line one\\nLine two \\\\ end');
    expect(escapeText('a,b;c\\d\r\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('embeds the photo as base64 JPEG that decodes back to the same bytes', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 250, 251, 252]);
    const lines = linksOf(buildVCard({ ...base, photoJpeg: new Uint8Array(jpeg) }));
    const photo = lines.find((l) => l.startsWith('PHOTO;ENCODING=b;TYPE=JPEG:'));
    expect(photo).toBeDefined();
    expect(Buffer.from(photo!.split(':')[1], 'base64').equals(jpeg)).toBe(true);
  });

  it('never exceeds 75 octets per physical line and never splits a Georgian character', () => {
    const georgianBio = 'ციფრული პროფესიების ცენტრი - '.repeat(12);
    const bigPhoto = new Uint8Array(4000).map((_, i) => i % 251);
    const text = buildVCard({ ...base, fullName: 'ია თავდიშვილი', bio: georgianBio, photoJpeg: bigPhoto });
    for (const physical of text.split('\r\n').filter(Boolean)) {
      expect(Buffer.byteLength(physical, 'utf8')).toBeLessThanOrEqual(75);
    }
    // a fold inside a multi-byte character would corrupt the text: the unfolded file must still hold exactly the input
    expect(unfold(text)).not.toContain(String.fromCharCode(0xfffd));
    expect(linksOf(text)).toContain(`NOTE:${escapeText(georgianBio.trim())}`);
    expect(linksOf(text)).toContain('FN:ია თავდიშვილი');
  });
});

describe('helpers', () => {
  it('folds a long ASCII line into 75-octet pieces that unfold to the original', () => {
    const long = `X:${'a'.repeat(300)}`;
    const folded = foldLine(long);
    expect(folded.split('\r\n').every((p) => Buffer.byteLength(p) <= 75)).toBe(true);
    expect(unfold(folded)).toBe(long);
    expect(foldLine('short')).toBe('short');
  });

  it('splits names into family / given', () => {
    expect(splitName('Ia Tavdishvili')).toEqual({ family: 'Tavdishvili', given: 'Ia' });
    expect(splitName('Mary Ann Smith')).toEqual({ family: 'Smith', given: 'Mary Ann' });
    expect(splitName('Madonna')).toEqual({ family: 'Madonna', given: '' });
  });

  it('normalises phone numbers for the dialer', () => {
    expect(normalizePhone('+995 551 14 14 11')).toBe('+995551141411');
    expect(normalizePhone('(0551) 14-14-11')).toBe('0551141411');
  });

  it('keeps the Content-Disposition header ASCII-safe and inline', () => {
    expect(vcardFileName('Ia Tavdishvili')).toBe('Ia_Tavdishvili_CDC.vcf');
    expect(vcardFileName('ია თავდიშვილი')).toBe('Contact_CDC.vcf');
    const header = vcardContentDisposition('ია თავდიშვილი');
    expect(header.startsWith('inline; filename="Contact_CDC.vcf"')).toBe(true);
    expect(/^[\x20-\x7e]+$/.test(header)).toBe(true); // Node throws on non-latin1 header characters
    expect(vcardContentDisposition("Mary O'Neil (CEO)")).toContain("filename*=UTF-8''Mary_O%27Neil_%28CEO%29_CDC.vcf"); // ' ( ) are not RFC 5987 attr-chars
    expect(vcardContentDisposition('Ia Tavdishvili')).toBe(`inline; filename="Ia_Tavdishvili_CDC.vcf"; filename*=UTF-8''Ia_Tavdishvili_CDC.vcf`);
  });
});
