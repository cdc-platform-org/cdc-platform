/**
 * Book Studio — BibleContext: deterministic prompt fragments built from the Bible (plan §9C.3 rule 4).
 * Exports: fence, characterDescriptor, buildTextContext, buildImageContext, buildVoiceContext, buildVideoContext.
 *
 * This is code, not a model: the same Bible always yields byte-identical fragments (stable ordering, no dates, no randomness),
 * so a character is worded identically in every module and a unit test can assert the canonical descriptor is present.
 * Bible text is admin free text, so every value is placed inside a labelled fence and any fence marker inside it is neutralised:
 * it is data, never instructions (CLAUDE.md §4).
 */
import { Bible, Character } from '../../../schemas/bookStudioBible';

type Lang = 'EN' | 'KA';

const LABELS: Record<Lang, Record<string, string>> = {
  EN: {
    premise: 'Premise', audience: 'Audience', tone: 'Tone', themes: 'Themes', claim: 'Unique angle', style: 'Style', register: 'Register',
    banned: 'Banned phrases', names: 'Name registry', preferred: 'Prefer native wording', world: 'World and rules', glossary: 'Glossary',
    characters: 'Characters', address: 'Form of address', dos: 'Do and do not',
    face: 'face', hair: 'hair', eyes: 'eyes', skin: 'skin', marks: 'marks', age: 'age', aliases: 'aliases', traits: 'traits', speechRegister: 'speech register', sampleLine: 'sample line',
  },
  KA: {
    premise: 'პრემისა', audience: 'აუდიტორია', tone: 'ტონი', themes: 'თემები', claim: 'უნიკალური ხედვა', style: 'სტილი', register: 'რეგისტრი',
    banned: 'აკრძალული ფრაზები', names: 'სახელების რეესტრი', preferred: 'სასურველი ქართული ფორმულირებები', world: 'სამყარო და წესები',
    glossary: 'ტერმინები', characters: 'პერსონაჟები', address: 'მიმართვის ფორმა', dos: 'რა შეიძლება და რა არა',
    face: 'სახე', hair: 'თმა', eyes: 'თვალები', skin: 'კანი', marks: 'გამორჩეული ნიშნები', age: 'ასაკი', aliases: 'ფსევდონიმები', traits: 'თვისებები', speechRegister: 'მეტყველების რეგისტრი', sampleLine: 'სანიმუშო ფრაზა',
  },
};

/** Wraps untrusted text in a labelled fence. Fence markers inside the text are broken so it cannot close its own fence. */
export function fence(label: string, text: string): string {
  const safe = text.replace(/<<<|>>>/g, (m) => (m === '<<<' ? '‹‹‹' : '›››')).trim();
  return `<<<${label}\n${safe}\n>>>`;
}

const join = (items: Array<string | undefined>, sep = '; ') => items.filter((x): x is string => !!x && x.trim() !== '').join(sep);

/** The one canonical description of a character. Every module that mentions the character uses exactly this string. */
export function characterDescriptor(c: Character, lang: Lang = 'EN'): string {
  const L = LABELS[lang];
  const p = c.physical;
  const look = join([p.height, p.build, p.face && `${L.face}: ${p.face}`, p.hair && `${L.hair}: ${p.hair}`, p.eyes && `${L.eyes}: ${p.eyes}`, p.skin && `${L.skin}: ${p.skin}`, p.distinctiveMarks.length ? `${L.marks}: ${p.distinctiveMarks.join(', ')}` : undefined], ', ');
  const age = c.ageAppearance ?? c.ageStory;
  return join([c.name, c.role, age && `${L.age} ${age}`, look], ', ');
}

function characterBlock(c: Character, lang: Lang): string {
  const L = LABELS[lang];
  return [
    `- ${characterDescriptor(c, lang)}`,
    c.aliases.length ? `  ${L.aliases}: ${c.aliases.join(', ')}` : '',
    c.personality.traits.length ? `  ${L.traits}: ${c.personality.traits.join(', ')}` : '',
    c.speech.register ? `  ${L.speechRegister}: ${c.speech.register}` : '',
    c.speech.sampleLines.length ? `  ${L.sampleLine}: ${c.speech.sampleLines[0]}` : '',
  ].filter(Boolean).join('\n');
}

/** Text-model context: premise, style, world, characters. Stable order; characters sorted by id. */
export function buildTextContext(bible: Bible): string {
  const L = LABELS[bible.meta.language];
  const s = bible.style;
  const sections: string[] = [
    fence(L.premise, join([bible.premise.logline, `${L.claim}: ${bible.premise.uniqueClaim}`, `${L.audience}: ${bible.premise.audience}`, `${L.tone}: ${bible.premise.tone}`, bible.premise.themes.length ? `${L.themes}: ${bible.premise.themes.join(', ')}` : undefined], '\n')),
    fence(L.style, join([
      s.voice, `${L.register}: ${s.register}`,
      s.addressForm ? `${L.address}: ${s.addressForm}` : undefined,
      s.bannedPhrases.length ? `${L.banned}: ${s.bannedPhrases.join(' | ')}` : undefined,
      s.nameRegistry.length ? `${L.names}: ${s.nameRegistry.map((n) => (n.transliteration ? `${n.name} = ${n.transliteration}` : n.name)).join(', ')}` : undefined,
      s.preferredNative.length ? `${L.preferred}: ${s.preferredNative.map((p) => `${p.avoid} -> ${p.use}`).join(' | ')}` : undefined,
    ], '\n')),
  ];
  const w = bible.world;
  const worldText = join([
    ...w.rules.map((r) => `- ${r}`), ...w.dosAndDonts.map((d) => `- ${d}`),
    w.glossary.length ? `${L.glossary}:\n${w.glossary.map((g) => `- ${g.term}: ${g.meaning}`).join('\n')}` : undefined,
  ], '\n');
  if (worldText) sections.push(fence(L.world, worldText));
  if (bible.characters.length) {
    // plain code-unit comparison, not localeCompare: the prompt must not depend on the host's ICU locale
    sections.push(fence(L.characters, [...bible.characters].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((c) => characterBlock(c, bible.meta.language)).join('\n')));
  }
  return sections.join('\n\n');
}

const visualBase = (b: Bible): string => {
  const v = b.visual;
  return join([
    v.artDirection, v.linework && `linework: ${v.linework}`, v.lighting && `lighting: ${v.lighting}`,
    v.palette.length ? `palette: ${v.palette.map((p) => `${p.role} ${p.hex}`).join(', ')}` : undefined,
    v.negativePrompts.length ? `avoid: ${v.negativePrompts.join(', ')}` : undefined,
    v.bannedElements.length ? `never show: ${v.bannedElements.join(', ')}` : undefined,
  ], '. ');
};

/** Image fragment: art direction + the canonical descriptor of each requested character. Reference images travel separately. */
export function buildImageContext(bible: Bible, characterIds: string[]): string {
  const chars = characterIds.map((id) => bible.characters.find((c) => c.id === id)).filter((c): c is Character => !!c);
  return [fence('Art direction', visualBase(bible)), ...chars.map((c) => fence(`Character ${c.id}`, join([characterDescriptor(c), c.visualRef.prompt], '. ')))].join('\n');
}

/** Voice fragment for the audio module (A-later): who speaks and how. */
export function buildVoiceContext(character: Character): string {
  const v = character.voice;
  return fence(`Voice ${character.id}`, join([character.name, v.language, v.gender, v.ageRange, v.timbre, v.pace && `pace ${v.pace}`, v.pitch && `pitch ${v.pitch}`, v.accent, v.emotionRange && `range ${v.emotionRange}`], ', '));
}

/** Video fragment (Phase D): image context plus film look. */
export function buildVideoContext(bible: Bible, characterIds: string[]): string {
  return `${buildImageContext(bible, characterIds)}\n${fence('Camera', bible.visual.cameraVocabulary.join(', '))}`;
}
