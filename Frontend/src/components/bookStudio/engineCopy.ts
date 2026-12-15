// Book Engine (Phase A1) admin copy, ka + en. Same convention as copy.ts: the admin area keeps its own dictionaries.
export type EngineCopy = ReturnType<typeof engineCopy>;

export function engineCopy(locale: string | undefined) {
  const en = locale === 'en';
  return {
    pickProject: en ? 'Project' : 'პროექტი',
    noProjects: en ? 'Create a project first (Projects tab).' : 'ჯერ შექმენით პროექტი („პროექტები“ ჩანართი).',
    // Bible
    bibleTitle: en ? 'Story & Character Bible' : 'ისტორიისა და პერსონაჟების ბიბლია',
    bibleHint: en
      ? 'The single source of truth for every module. Edit the JSON, then save: each save becomes a new version. Fill in at least the premise logline and the style voice before generating an outline.'
      : 'ყველა მოდულის ერთადერთი წყარო. შეცვალეთ JSON და შეინახეთ: ყოველი შენახვა ახალი ვერსიაა. მონახაზის შექმნამდე შეავსეთ მინიმუმ პრემისის მოკლე აღწერა და სტილის ხმა.',
    version: en ? 'Version' : 'ვერსია',
    save: en ? 'Save new version' : 'ახალი ვერსიის შენახვა',
    saved: en ? 'Saved.' : 'შენახულია.',
    unchanged: en ? 'No changes to save.' : 'შესანახი ცვლილება არ არის.',
    invalidJson: en ? 'This is not valid JSON.' : 'ეს არ არის სწორი JSON.',
    conflict: en ? 'Someone else saved a newer version. Reload and re-apply your edit.' : 'სხვამ უფრო ახალი ვერსია შეინახა. გადატვირთეთ და ცვლილება ხელახლა შეიტანეთ.',
    locks: en ? 'Locks' : 'ჩაკეტვა',
    locked: en ? 'locked' : 'ჩაკეტილია',
    stale: en ? 'stale: rebuild dependent assets' : 'მოძველებულია: დამოკიდებული მასალა თავიდან უნდა შეიქმნას',
    lock: en ? 'Lock' : 'ჩაკეტვა',
    unlock: en ? 'Unlock' : 'გახსნა',
    unlockWarn: en ? 'Unlocking marks everything built from this part as stale. Continue?' : 'გახსნისას ყველაფერი, რაც ამ ნაწილზეა დაფუძნებული, მოძველებულად მოინიშნება. გავაგრძელოთ?',
    history: en ? 'Version history' : 'ვერსიების ისტორია',
    // Manuscript
    outlineTitle: en ? 'Outline (gate 1)' : 'მონახაზი (პირველი დადასტურება)',
    chapters: en ? 'Chapters' : 'თავები',
    wordsPerChapter: en ? 'Words per chapter' : 'სიტყვა თავში',
    chapterCount: en ? 'Number of chapters' : 'თავების რაოდენობა',
    showCost: en ? 'Show cost' : 'ფასის ნახვა',
    cost: (usd: number, worst: number) => (en ? `Estimated cost: $${usd.toFixed(2)} (worst case $${worst.toFixed(2)})` : `სავარაუდო ღირებულება: $${usd.toFixed(2)} (უარესი შემთხვევა: $${worst.toFixed(2)})`),
    generate: en ? 'Generate' : 'შექმნა',
    redraft: en ? 'Draft again' : 'ხელახლა დაწერა',
    draft: en ? 'Draft chapter' : 'თავის დაწერა',
    approve: en ? 'Approve' : 'დადასტურება',
    approveOutlineWarn: en ? 'Approving locks the book language and allows chapter drafting. Approve this outline?' : 'დადასტურებისას წიგნის ენა იკეტება და თავების წერა შესაძლებელი ხდება. დავადასტუროთ ეს მონახაზი?',
    approved: en ? 'Approved' : 'დადასტურებულია',
    working: en ? 'Working… this can take a minute.' : 'მუშაობს… ამას ერთი წუთი შეიძლება დასჭირდეს.',
    capReached: en ? 'A spending cap blocks this action.' : 'ხარჯის ლიმიტი ამ მოქმედებას აჩერებს.',
    failedBilled: en ? 'The model gave no usable answer. The attempts were billed and logged; nothing was saved.' : 'მოდელმა გამოსადეგი პასუხი ვერ მოგვცა. მცდელობები ანაზღაურებადია და ჩაწერილია; არაფერი შენახულა.',
    failed: en ? 'The action failed.' : 'მოქმედება ვერ შესრულდა.',
    editorFindings: en ? 'Editor findings still open' : 'რედაქტორის გადაუჭრელი შენიშვნები',
    kaMaxWords: en ? 'Georgian chapters: up to 3000 words.' : 'ქართული თავი: მაქსიმუმ 3000 სიტყვა.',
    words: en ? 'words' : 'სიტყვა',
    qaPassed: en ? 'QA passed' : 'შემოწმება გავლილია',
    qaFailed: en ? 'QA found problems' : 'შემოწმებამ პრობლემები აჩვენა',
    status: { DRAFT: en ? 'Draft' : 'დრაფტი', QA_FAILED: en ? 'QA failed' : 'შემოწმება ვერ გაიარა', READY_FOR_REVIEW: en ? 'Ready for review' : 'მზადაა გადასახედად', APPROVED: en ? 'Approved' : 'დადასტურებული' },
    kaNote: en ? 'Georgian chapters always get a literary-editor pass; a native-speaker read is still required before publishing.' : 'ქართული თავები ყოველთვის გადის ლიტერატურული რედაქტორის გავლას; გამოცემამდე მაინც აუცილებელია მშობლიური ენის მატარებლის წაკითხვა.',
  };
}
