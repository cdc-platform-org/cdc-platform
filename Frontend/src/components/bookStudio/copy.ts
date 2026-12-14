// Book Studio admin console copy (ka + en). The admin area keeps its own ka/en dictionaries (see data/adminDict.ts),
// so this file follows that convention instead of the public-site locale JSON files.
export type StudioCopy = ReturnType<typeof copyFor>;

export function copyFor(locale: string | undefined) {
  const en = locale === 'en';
  return {
    title: en ? 'Book Studio' : 'წიგნის სტუდია',
    subtitle: en
      ? 'A standalone publishing & transmedia studio: books for Amazon KDP, Etsy and cdc.org.ge, then marketing, audio and film.'
      : 'დამოუკიდებელი საგამომცემლო და ტრანსმედია სტუდია: წიგნები Amazon KDP-ის, Etsy-სა და cdc.org.ge-სთვის, შემდეგ მარკეტინგი, აუდიო და ფილმი.',
    tabs: {
      projects: en ? 'Projects' : 'პროექტები',
      research: en ? 'Research' : 'კვლევა',
      bible: 'Bible',
      manuscript: en ? 'Manuscript' : 'ხელნაწერი',
      illustrations: en ? 'Illustrations' : 'ილუსტრაციები',
      exports: en ? 'Exports & KDP' : 'ექსპორტი და KDP',
      marketing: en ? 'Marketing' : 'მარკეტინგი',
      audio: en ? 'Audio' : 'აუდიო',
      film: en ? 'Film' : 'ფილმი',
      costs: en ? 'Costs & Caps' : 'ხარჯი და ლიმიტები',
    },
    phase: (p: string) => (en ? `Phase ${p}` : `ფაზა ${p}`),
    comingIn: (p: string, tab: string) =>
      en ? `"${tab}" arrives in Phase ${p} and is not built yet. Nothing here spends money.` : `„${tab}“ ფაზა ${p}-ში დაემატება, ჯერ არ არის აშენებული. აქ არაფერი ხარჯავს თანხას.`,
    moduleOff: en ? 'Module is switched off in Costs & Caps.' : 'მოდული გამორთულია „ხარჯი და ლიმიტები“-ში.',
    moduleOn: en ? 'Module is switched on.' : 'მოდული ჩართულია.',
    loading: en ? 'Loading…' : 'იტვირთება…',
    loadFailed: en ? 'Could not load the studio.' : 'სტუდიის ჩატვირთვა ვერ მოხერხდა.',
    saved: en ? 'Saved' : 'შენახულია',
    saveFailed: en ? 'Could not save.' : 'შენახვა ვერ მოხერხდა.',
    create: {
      heading: en ? 'New project' : 'ახალი პროექტი',
      title: en ? 'Working title' : 'სამუშაო სათაური',
      genre: en ? 'Genre / niche' : 'ჟანრი / ნიშა',
      language: en ? 'Book language' : 'წიგნის ენა',
      langEn: 'English (EN)',
      langKa: 'ქართული (KA)',
      channelsEn: en ? 'Channels: Amazon KDP + Etsy' : 'არხები: Amazon KDP + Etsy',
      channelsKa: en ? 'Channels: cdc.org.ge + Etsy' : 'არხები: cdc.org.ge + Etsy',
      kdpWarning: en
        ? 'Amazon KDP does not natively support Georgian publishing. Georgian books target cdc.org.ge and Etsy; the KDP files stay available as plain print-ready PDFs only.'
        : 'Amazon KDP ქართულ ენაზე გამოცემას ოფიციალურად არ უჭერს მხარს. ქართული წიგნები განკუთვნილია cdc.org.ge-სა და Etsy-სთვის; KDP ფაილები მხოლოდ ჩვეულებრივი საბეჭდი PDF-ის სახით რჩება.',
      lockNote: en ? 'The language is locked after the outline is approved.' : 'ენა იკეტება წიგნის სტრუქტურის (outline-ის) დამტკიცების შემდეგ.',
      trim: en ? 'Trim size (in)' : 'ფორმატი (ინჩი)',
      paper: en ? 'Paper' : 'ქაღალდი',
      bleed: en ? 'Interior has bleed' : 'ინტერიერს აქვს bleed',
      submit: en ? 'Create project' : 'პროექტის შექმნა',
      cap: (usd: number) => (en ? `Spend cap for this project: $${usd}` : `ამ პროექტის ხარჯის ლიმიტი: $${usd}`),
    },
    list: {
      empty: en ? 'No projects yet.' : 'პროექტები ჯერ არ არის.',
      archive: en ? 'Archive' : 'დაარქივება',
      activate: en ? 'Activate' : 'გააქტიურება',
      status: { DRAFT: en ? 'Draft' : 'დრაფტი', ACTIVE: en ? 'Active' : 'აქტიური', PAUSED_BUDGET: en ? 'Paused (budget)' : 'შეჩერებული (ბიუჯეტი)', ARCHIVED: en ? 'Archived' : 'დაარქივებული' },
    },
    costs: {
      today: en ? 'Spent today (UTC)' : 'დღეს დახარჯული (UTC)',
      month: en ? 'Spent this month' : 'ამ თვეში დახარჯული',
      daily: en ? 'Daily cap (USD)' : 'დღიური ლიმიტი (USD)',
      monthly: en ? 'Monthly cap (USD)' : 'თვიური ლიმიტი (USD)',
      capEn: en ? 'Default project cap, EN (USD)' : 'პროექტის ლიმიტი, EN (USD)',
      capKa: en ? 'Default project cap, KA (USD)' : 'პროექტის ლიმიტი, KA (USD)',
      modules: en ? 'Modules (per-project cap in USD)' : 'მოდულები (ლიმიტი თითო პროექტზე, USD)',
      enabled: en ? 'On' : 'ჩართული',
      save: en ? 'Save caps' : 'ლიმიტების შენახვა',
      rule: en
        ? 'Every paid call reserves its estimated cost first and is refused when any cap would be crossed. Only a SUPER_ADMIN can change caps; every change is logged.'
        : 'ყოველი ფასიანი ზარი ჯერ ხარჯს რეზერვავს და ეთიშება, თუ რომელიმე ლიმიტი გადაიკვეთება. ლიმიტებს მხოლოდ SUPER_ADMIN ცვლის; ყოველი ცვლილება ჩაიწერება.',
      superOnly: en ? 'Only a SUPER_ADMIN can change caps.' : 'ლიმიტებს მხოლოდ SUPER_ADMIN ცვლის.',
    },
    kdp: {
      heading: en ? 'KDP geometry calculator' : 'KDP გეომეტრიის კალკულატორი',
      pages: en ? 'Interior pages' : 'ინტერიერის გვერდები',
      run: en ? 'Calculate' : 'გამოთვლა',
      finalPages: en ? 'Final (even) page count' : 'საბოლოო (ლუწი) გვერდების რაოდენობა',
      gutter: en ? 'Inside (gutter) margin' : 'შიდა (gutter) ველი',
      outer: en ? 'Min outside/top/bottom margin' : 'მინ. გარე/ზედა/ქვედა ველი',
      page: en ? 'Interior page size' : 'ინტერიერის გვერდის ზომა',
      spine: en ? 'Spine width' : 'ხერხემლის სიგანე',
      wrap: en ? 'Full-wrap cover size' : 'სრული ყდის ზომა',
      spineText: en ? 'Spine text allowed' : 'ხერხემალზე ტექსტი დაშვებულია',
      barcode: en ? 'Barcode zone (2 × 1.2 in, from left/bottom)' : 'ბარკოდის ზონა (2 × 1.2 in, მარცხნიდან/ქვემოდან)',
      yes: en ? 'yes' : 'კი',
      no: en ? 'no (under 79 pages)' : 'არა (79 გვერდზე ნაკლები)',
      note: en ? 'Pure geometry from the plan\'s KDP rules; no AI cost. Values marked "verify" in the plan are re-checked against KDP\'s calculator in milestone M1.' : 'წმინდა გეომეტრია გეგმის KDP წესებით; AI ხარჯი არ არის. გეგმაში „verify“-ით მონიშნული მნიშვნელობები M1-ში KDP-ის კალკულატორთან მოწმდება.',
    },
  };
}
