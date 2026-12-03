/**
 * Knowledge curator - the Verified Source Registry ("Layer A"): official, public sources only (pure, no I/O).
 * Exports: SOURCE_REGISTRY, ALLOWED_DOMAINS, RegistryEntry, RegistrySeed, FolderSlug, matchRegistry, isOfficialUrl, isOfficialUrlForTool.
 *
 * Every seed is the official download page or the official documentation / learning hub of a tool or subject.
 * The registry needs no key and no search engine: the curator picks the entries that match a topic, fetches their
 * seeds (curatorFetch.ts: https, allow-listed host on every hop, SSRF guard) and lets Azure OpenAI write a short
 * note from the text it really downloaded. ALLOWED_DOMAINS (the union of the entries' exact host names) is also the allow-list
 * for the optional search layer (searchProviders.ts) and for every officialInstallUrl that Aia is allowed to use.
 * Adding a source = adding an entry here (a code change on purpose: a new domain is a security decision).
 * Some vendors answer scripts with 403 (adobe.com, blender.org): those seeds are skipped at run time with a clear
 * reason and the document has to be added by hand.
 */
import { stemOf, topicTerms, words } from '../knowledgeBase/textTerms';
import { isAllowedHost } from './urlGuard';

export type FolderSlug = 'design-graphics' | 'programming-web' | 'video-audio-3d' | 'ai-tools' | 'business-office' | 'uncategorized';

export interface RegistrySeed {
  url: string;
  type: 'OFFICIAL_INSTALL' | 'OFFICIAL_DOCS' | 'TUTORIAL' | 'AI_TOOL';
}

export interface RegistryEntry {
  key: string;
  name: string;
  folderSlug: FolderSlug;
  /** The Aia tool key (aiaDemo/canvas TOOL_LINKS) when this entry is a program Aia can send a student to install. */
  toolKey?: string;
  /** Georgian and English words a topic may use for it. */
  keywords: string[];
  /** The EXACT host names this entry may fetch from, redirects included (no subdomain wildcard: see urlGuard.isAllowedHost). */
  domains: string[];
  seeds: RegistrySeed[];
}

export const SOURCE_REGISTRY: readonly RegistryEntry[] = [
  // ---- design & graphics ------------------------------------------------------------------------------------
  { key: 'figma', name: 'Figma', folderSlug: 'design-graphics', toolKey: 'figma', domains: ['www.figma.com', 'figma.com', 'help.figma.com'],
    keywords: ['figma', 'ფიგმა', 'ui', 'ux', 'interface', 'ინტერფეისი', 'prototype', 'პროტოტიპი', 'graphic', 'design', 'გრაფიკული', 'დიზაინი'],
    seeds: [{ url: 'https://www.figma.com/downloads/', type: 'OFFICIAL_INSTALL' }, { url: 'https://help.figma.com/hc/en-us', type: 'OFFICIAL_DOCS' }] },
  { key: 'photoshop', name: 'Adobe Photoshop', folderSlug: 'design-graphics', toolKey: 'photoshop', domains: ['www.adobe.com', 'adobe.com', 'helpx.adobe.com'],
    keywords: ['photoshop', 'ფოტოშოპი', 'photo', 'ფოტო', 'retouching', 'რეტუში', 'image', 'editing', 'graphic', 'design', 'გრაფიკული', 'დიზაინი'],
    seeds: [{ url: 'https://www.adobe.com/products/photoshop.html', type: 'OFFICIAL_INSTALL' }, { url: 'https://helpx.adobe.com/photoshop/user-guide.html', type: 'OFFICIAL_DOCS' }] },
  { key: 'illustrator', name: 'Adobe Illustrator', folderSlug: 'design-graphics', toolKey: 'illustrator', domains: ['www.adobe.com', 'adobe.com', 'helpx.adobe.com'],
    keywords: ['illustrator', 'ილუსტრატორი', 'vector', 'ვექტორული', 'logo', 'ლოგო', 'graphic', 'design', 'გრაფიკული', 'დიზაინი'],
    seeds: [{ url: 'https://www.adobe.com/products/illustrator.html', type: 'OFFICIAL_INSTALL' }, { url: 'https://helpx.adobe.com/illustrator/user-guide.html', type: 'OFFICIAL_DOCS' }] },
  { key: 'canva', name: 'Canva', folderSlug: 'design-graphics', toolKey: 'canva', domains: ['www.canva.com', 'canva.com'],
    keywords: ['canva', 'კანვა', 'template', 'შაბლონი', 'social', 'presentation', 'პრეზენტაცია', 'graphic', 'design', 'გრაფიკული', 'დიზაინი'],
    seeds: [{ url: 'https://www.canva.com/download/', type: 'OFFICIAL_INSTALL' }, { url: 'https://www.canva.com/design-school/', type: 'TUTORIAL' }] },
  { key: 'gimp', name: 'GIMP', folderSlug: 'design-graphics', toolKey: 'gimp', domains: ['www.gimp.org', 'gimp.org', 'docs.gimp.org'],
    keywords: ['gimp', 'image', 'editing', 'photo', 'ფოტო', 'graphic', 'design', 'გრაფიკული', 'დიზაინი'],
    seeds: [{ url: 'https://www.gimp.org/downloads/', type: 'OFFICIAL_INSTALL' }, { url: 'https://docs.gimp.org/', type: 'OFFICIAL_DOCS' }] },
  { key: 'inkscape', name: 'Inkscape', folderSlug: 'design-graphics', toolKey: 'inkscape', domains: ['inkscape.org', 'www.inkscape.org'],
    keywords: ['inkscape', 'vector', 'svg', 'ვექტორული', 'გრაფიკა', 'graphic', 'design', 'გრაფიკული', 'დიზაინი'],
    seeds: [{ url: 'https://inkscape.org/release/', type: 'OFFICIAL_INSTALL' }, { url: 'https://inkscape.org/learn/', type: 'TUTORIAL' }] },
  { key: 'krita', name: 'Krita', folderSlug: 'design-graphics', domains: ['krita.org', 'docs.krita.org'],
    keywords: ['krita', 'კრიტა', 'painting', 'drawing', 'illustration', 'ხატვა', 'ილუსტრაცია'],
    seeds: [{ url: 'https://krita.org/en/download/', type: 'OFFICIAL_INSTALL' }, { url: 'https://docs.krita.org/en/user_manual.html', type: 'OFFICIAL_DOCS' }] },

  // ---- programming & web --------------------------------------------------------------------------------------
  { key: 'vscode', name: 'Visual Studio Code', folderSlug: 'programming-web', toolKey: 'vscode', domains: ['code.visualstudio.com'],
    keywords: ['vscode', 'code', 'editor', 'redaktor', 'რედაქტორი', 'programming', 'პროგრამირება', 'კოდი'],
    seeds: [{ url: 'https://code.visualstudio.com/download', type: 'OFFICIAL_INSTALL' }, { url: 'https://code.visualstudio.com/docs', type: 'OFFICIAL_DOCS' }] },
  { key: 'git', name: 'Git', folderSlug: 'programming-web', toolKey: 'git', domains: ['git-scm.com', 'www.git-scm.com'],
    keywords: ['git', 'version', 'control', 'ვერსიების', 'კონტროლი', 'programming', 'პროგრამირება'],
    seeds: [{ url: 'https://git-scm.com/downloads', type: 'OFFICIAL_INSTALL' }, { url: 'https://git-scm.com/doc', type: 'OFFICIAL_DOCS' }] },
  { key: 'nodejs', name: 'Node.js', folderSlug: 'programming-web', toolKey: 'nodejs', domains: ['nodejs.org', 'www.nodejs.org'],
    keywords: ['node', 'nodejs', 'javascript', 'backend', 'server', 'სერვერი', 'programming', 'პროგრამირება', 'web', 'ვებ'],
    seeds: [{ url: 'https://nodejs.org/en/download', type: 'OFFICIAL_INSTALL' }, { url: 'https://nodejs.org/learn/getting-started/introduction-to-nodejs', type: 'OFFICIAL_DOCS' }] },
  { key: 'python', name: 'Python', folderSlug: 'programming-web', toolKey: 'python', domains: ['www.python.org', 'python.org', 'docs.python.org'],
    keywords: ['python', 'პითონი', 'პაითონი', 'programming', 'პროგრამირება', 'automation', 'ავტომატიზაცია', 'data', 'მონაცემები'],
    seeds: [{ url: 'https://www.python.org/downloads/', type: 'OFFICIAL_INSTALL' }, { url: 'https://docs.python.org/3/tutorial/index.html', type: 'OFFICIAL_DOCS' }] },
  { key: 'web-standards', name: 'Web development (MDN, W3C)', folderSlug: 'programming-web', domains: ['developer.mozilla.org', 'www.w3.org', 'w3.org'],
    keywords: ['html', 'css', 'javascript', 'web', 'ვებ', 'ვებ-დეველოპმენტი', 'frontend', 'website', 'ვებსაიტი', 'development', 'დეველოპმენტი'],
    seeds: [{ url: 'https://developer.mozilla.org/en-US/docs/Learn_web_development', type: 'TUTORIAL' }, { url: 'https://www.w3.org/standards/', type: 'OFFICIAL_DOCS' }] },
  { key: 'github-docs', name: 'GitHub Docs', folderSlug: 'programming-web', domains: ['docs.github.com'],
    keywords: ['github', 'repository', 'რეპოზიტორია', 'collaboration', 'git', 'pull', 'request'],
    seeds: [{ url: 'https://docs.github.com/en/get-started', type: 'OFFICIAL_DOCS' }] },
  { key: 'microsoft-learn', name: 'Microsoft Learn', folderSlug: 'programming-web', domains: ['learn.microsoft.com'],
    keywords: ['microsoft', 'azure', 'cloud', 'ღრუბელი', 'c#', 'dotnet', 'training', 'სწავლება'],
    seeds: [{ url: 'https://learn.microsoft.com/en-us/training/', type: 'TUTORIAL' }] },

  // ---- video, audio & 3D --------------------------------------------------------------------------------------
  { key: 'blender', name: 'Blender', folderSlug: 'video-audio-3d', toolKey: 'blender', domains: ['www.blender.org', 'blender.org', 'docs.blender.org'],
    keywords: ['blender', 'ბლენდერი', '3d', 'modeling', 'მოდელირება', 'animation', 'ანიმაცია'],
    seeds: [{ url: 'https://www.blender.org/download/', type: 'OFFICIAL_INSTALL' }, { url: 'https://docs.blender.org/manual/en/latest/', type: 'OFFICIAL_DOCS' }] },
  { key: 'davinci', name: 'DaVinci Resolve', folderSlug: 'video-audio-3d', toolKey: 'davinci', domains: ['www.blackmagicdesign.com', 'blackmagicdesign.com'],
    keywords: ['davinci', 'resolve', 'video', 'ვიდეო', 'editing', 'მონტაჟი', 'color', 'grading'],
    seeds: [{ url: 'https://www.blackmagicdesign.com/products/davinciresolve', type: 'OFFICIAL_INSTALL' }, { url: 'https://www.blackmagicdesign.com/products/davinciresolve/training', type: 'TUTORIAL' }] },
  { key: 'obs', name: 'OBS Studio', folderSlug: 'video-audio-3d', toolKey: 'obs', domains: ['obsproject.com', 'www.obsproject.com'],
    keywords: ['obs', 'streaming', 'სტრიმი', 'recording', 'ჩაწერა', 'screen', 'ეკრანი', 'live', 'ლაივ'],
    seeds: [{ url: 'https://obsproject.com/download', type: 'OFFICIAL_INSTALL' }, { url: 'https://obsproject.com/kb/', type: 'OFFICIAL_DOCS' }] },
  { key: 'audacity', name: 'Audacity', folderSlug: 'video-audio-3d', domains: ['www.audacityteam.org', 'audacityteam.org', 'manual.audacityteam.org'],
    keywords: ['audacity', 'audio', 'აუდიო', 'podcast', 'პოდკასტი', 'sound', 'ხმა'],
    seeds: [{ url: 'https://www.audacityteam.org/download/', type: 'OFFICIAL_INSTALL' }, { url: 'https://manual.audacityteam.org/', type: 'OFFICIAL_DOCS' }] },

  // ---- AI tools & automation ----------------------------------------------------------------------------------
  { key: 'azure-openai', name: 'Azure OpenAI', folderSlug: 'ai-tools', domains: ['learn.microsoft.com'],
    keywords: ['ai', 'openai', 'gpt', 'prompt', 'პრომპტი', 'პრომპტინგი', 'chatbot', 'ჩატბოტი', 'ხელოვნური', 'ინტელექტი', 'azure'],
    seeds: [{ url: 'https://learn.microsoft.com/en-us/azure/ai-foundry/openai/overview', type: 'AI_TOOL' }] },
  { key: 'gemini', name: 'Google Gemini API', folderSlug: 'ai-tools', domains: ['ai.google.dev', 'aistudio.google.com'],
    keywords: ['ai', 'gemini', 'google', 'prompt', 'პრომპტი', 'პრომპტინგი', 'ხელოვნური', 'ინტელექტი'],
    seeds: [{ url: 'https://ai.google.dev/gemini-api/docs', type: 'AI_TOOL' }] },

  // ---- business & office --------------------------------------------------------------------------------------
  { key: 'excel', name: 'Microsoft Excel', folderSlug: 'business-office', domains: ['support.microsoft.com'],
    keywords: ['excel', 'ექსელი', 'spreadsheet', 'ცხრილები', 'office', 'საოფისე', 'formulas', 'ფორმულები'],
    seeds: [{ url: 'https://support.microsoft.com/en-us/excel/', type: 'OFFICIAL_DOCS' }] },

  // ---- business English for founders (the official learning hubs of the "AI Business English for Startups" course) --------------
  // Exact host names only, redirects included. Added on purpose (a new domain is a security decision): YC, Techstars and Stripe publish
  // free founder guides; Cambridge and the British Council are the reference for business-English levels and learning material.
  { key: 'yc-library', name: 'Y Combinator Startup Library', folderSlug: 'business-office', domains: ['www.ycombinator.com', 'ycombinator.com', 'blog.ycombinator.com'],
    keywords: ['startup', 'სტარტაპი', 'pitch', 'pitching', 'პიჩინგი', 'investor', 'ინვესტორი', 'fundraising', 'ფანდრეიზინგი', 'founder', 'დამფუძნებელი', 'demo', 'seed', 'cold', 'email', 'business', 'english', 'ბიზნეს', 'ინგლისური'],
    seeds: [{ url: 'https://www.ycombinator.com/library', type: 'TUTORIAL' }, { url: 'https://www.ycombinator.com/blog/guide-to-demo-day-pitches/', type: 'TUTORIAL' }] },
  { key: 'techstars', name: 'Techstars Entrepreneur Toolkit', folderSlug: 'business-office', domains: ['www.techstars.com', 'techstars.com', 'toolkit.techstars.com'],
    keywords: ['startup', 'სტარტაპი', 'pitch', 'pitching', 'პიჩინგი', 'investor', 'ინვესტორი', 'deck', 'fundraising', 'founder', 'sales', 'გაყიდვები', 'business', 'english', 'ბიზნეს', 'ინგლისური'],
    seeds: [{ url: 'https://toolkit.techstars.com/master-your-pitch', type: 'TUTORIAL' }, { url: 'https://www.techstars.com/blog/founder-advice/how-to-approach-investors', type: 'TUTORIAL' }] },
  { key: 'stripe-atlas', name: 'Stripe Atlas and startup guides', folderSlug: 'business-office', domains: ['stripe.com', 'docs.stripe.com'],
    keywords: ['startup', 'სტარტაპი', 'safe', 'term', 'sheet', 'equity', 'cap', 'table', 'fundraising', 'investor', 'ინვესტორი', 'incorporation', 'atlas', 'business', 'ბიზნეს', 'english', 'ინგლისური'],
    seeds: [{ url: 'https://docs.stripe.com/atlas/fundraise-with-safes', type: 'OFFICIAL_DOCS' }, { url: 'https://stripe.com/resources/more/how-to-reach-out-to-investors-for-your-startup', type: 'TUTORIAL' }] },
  { key: 'british-council-business', name: 'British Council LearnEnglish - Business English', folderSlug: 'business-office', domains: ['learnenglish.britishcouncil.org', 'www.britishcouncil.org'],
    keywords: ['business', 'ბიზნეს', 'english', 'ინგლისური', 'email', 'emails', 'writing', 'meetings', 'presentation', 'presentations', 'პრეზენტაცია', 'negotiation', 'მოლაპარაკება'],
    seeds: [{ url: 'https://learnenglish.britishcouncil.org/free-resources/business', type: 'TUTORIAL' }] },
  { key: 'cambridge-english', name: 'Cambridge English - business English', folderSlug: 'business-office', domains: ['www.cambridgeenglish.org', 'cambridgeenglish.org'],
    keywords: ['business', 'ბიზნეს', 'english', 'ინგლისური', 'cefr', 'level', 'levels', 'linguaskill', 'presentation', 'presentations', 'negotiation', 'მოლაპარაკება'],
    seeds: [{ url: 'https://www.cambridgeenglish.org/exams-and-tests/qualifications/business/', type: 'OFFICIAL_DOCS' }] },
];

/** Every host the curator may fetch from or that an officialInstallUrl may point to. */
export const ALLOWED_DOMAINS: readonly string[] = [...new Set(SOURCE_REGISTRY.flatMap((entry) => entry.domains))];

const keywordStems = new Map<string, Set<string>>(SOURCE_REGISTRY.map((entry) => [entry.key, new Set(words(entry.keywords.join(' ')).map(stemOf))]));

/** The entries that fit a topic, best first (the more of the topic's key words an entry knows, the better; registry order breaks ties). */
export function matchRegistry(topic: string, limit = 3): RegistryEntry[] {
  const terms = topicTerms(topic);
  if (terms.length === 0) return [];
  return SOURCE_REGISTRY.map((entry, order) => ({ entry, order, score: terms.filter((term) => keywordStems.get(entry.key)?.has(term)).length }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((item) => item.entry);
}

function isHttpsDefaultPort(url: URL): boolean {
  return url.protocol === 'https:' && !url.username && !url.password && (url.port === '' || url.port === '443');
}

/** https + an allow-listed host. */
export function isOfficialUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return isHttpsDefaultPort(url) && isAllowedHost(url.hostname, ALLOWED_DOMAINS);
  } catch {
    return false;
  }
}

/** True when `raw` is an official https page of THE SAME tool: Aia sends a student to install "figma" only to a figma host, never to another vendor's. */
export function isOfficialUrlForTool(toolKey: string, raw: string): boolean {
  const entry = SOURCE_REGISTRY.find((item) => item.toolKey === toolKey);
  if (!entry) return false;
  try {
    const url = new URL(raw);
    return isHttpsDefaultPort(url) && isAllowedHost(url.hostname, entry.domains);
  } catch {
    return false;
  }
}
