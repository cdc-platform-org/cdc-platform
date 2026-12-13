import { formatSrt, splitCaptions, templateScripts } from '../script';
import { audioGraph, captionSvg } from '../render';
import { sniffAudioKind } from '../../storage/mediaSniff';

describe('splitCaptions', () => {
  it('makes one caption per sentence across paragraphs', () => {
    expect(splitCaptions('Hello there. This is it!\n\nSecond paragraph?')).toEqual(['Hello there.', 'This is it!', 'Second paragraph?']);
  });
  it('cuts a very long sentence below the caption limit and keeps Georgian text', () => {
    const long = `${'გამარჯობა, ეს არის ძალიან გრძელი წინადადება, '.repeat(6)}ბოლო.`;
    const lines = splitCaptions(long);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => l.length <= 110)).toBe(true);
  });
  it('drops lines without letters or digits', () => {
    expect(splitCaptions('...\n\nOk.')).toEqual(['Ok.']);
  });
});

describe('formatSrt', () => {
  it('writes numbered cues with comma milliseconds', () => {
    expect(formatSrt([{ start: 0, end: 1.5, text: 'A' }, { start: 3661.25, end: 3662, text: 'B' }])).toBe(
      '1\n00:00:00,000 --> 00:00:01,500\nA\n\n2\n01:01:01,250 --> 01:01:02,000\nB\n'
    );
  });
});

describe('audioGraph', () => {
  it('without music only masters the voice', () => {
    expect(audioGraph(30, null)).not.toContain('amix');
  });
  it('with music loops, fades out at the end and ducks under the voice', () => {
    const g = audioGraph(30, { volume: 0.15 });
    expect(g).toContain('volume=0.150');
    expect(g).toContain('afade=t=out:st=27.50:d=2.5');
    expect(g).toContain('sidechaincompress');
  });
  it('clamps the volume to 0..1', () => {
    expect(audioGraph(10, { volume: 5 })).toContain('volume=1.000');
  });
});

describe('captionSvg', () => {
  it('escapes markup in the caption and the title', () => {
    const svg = captionSvg('A <b> & C', 'say "<script>"', 0, 3, 'en');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });
});

describe('templateScripts', () => {
  it('builds both languages from the item facts', () => {
    const s = templateScripts({ key: 'tool:x', kind: 'tool', title: { ka: 'ხელსაწყო', en: 'Tool' }, description: { ka: 'აღწერა.', en: 'Does things.' }, features: { ka: [], en: ['Fast', 'Easy'] }, pricing: { ka: '', en: '10 ₾' } });
    expect(s.en).toContain('Tool');
    expect(s.en).toContain('Fast. Easy.');
    expect(s.en).toContain('10 ₾');
    expect(s.ka).toContain('ხელსაწყო');
  });
});

describe('sniffAudioKind', () => {
  it('recognises the four allowed formats and refuses others', () => {
    expect(sniffAudioKind(Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00\x00\x00', 'latin1'))).toBe('mp3');
    expect(sniffAudioKind(Buffer.from('RIFF0000WAVEfmt ', 'latin1'))).toBe('wav');
    expect(sniffAudioKind(Buffer.from('OggS\x00\x02\x00\x00\x00\x00\x00\x00', 'latin1'))).toBe('ogg');
    expect(sniffAudioKind(Buffer.from('\x00\x00\x00\x20ftypM4A \x00\x00', 'latin1'))).toBe('m4a');
    expect(sniffAudioKind(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00', 'latin1'))).toBeNull();
  });
});
