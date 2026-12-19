// Texts of the Photos -> PDF panel (ImagesToPdfPanel.tsx) in Georgian and English. The type makes both languages carry exactly the same
// keys, so a text added in one and forgotten in the other fails the typecheck. Georgian uses the polite form (თქვენ), like the
// uploader texts next to it (i18n/admin/ka/bannersQr.ts). The plan dialog's texts live in QrPlanPanel.tsx.

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export interface ImagesToPdfCopy {
  choose: string;
  formats: string;
  counterFree: (n: number, max: number) => string;
  counterPlan: (n: number, max: number) => string;
  titleLabel: string;
  titlePlaceholder: string;
  pages: string;
  page: (n: number) => string;
  moveEarlier: (n: number) => string;
  moveLater: (n: number) => string;
  remove: (n: number) => string;
  removeAll: string;
  orderHint: string;
  create: string;
  preparing: string;
  uploading: (percent: number) => string;
  building: string;
  done: (pages: number) => string;
  viewPdf: string;
  viewPhotos: string;
  /** Older backend without the photo page: the code holds the PDF link. */
  linkNote: string;
  viewerNote: string;
  stale: string;
  skippedType: (names: string) => string;
  skippedSize: (names: string, maxMb: number) => string;
  skippedEmpty: (names: string) => string;
  upgradeTitle: (max: number) => string;
  notAdded: (n: number) => string;
  upgradeBody: (planMax: number) => string;
  choosePlan: string;
  planMaxReached: (max: number) => string;
  removeExtra: (n: number) => string;
  photoTooLarge: (n: number, maxMb: number) => string;
  invalidImage: (n: number) => string;
  imageTooLarge: (maxMb: number) => string;
  totalTooLarge: (maxMb: number) => string;
  pdfTooLarge: (maxMb: number) => string;
  storageFull: string;
  inProgress: string;
  rateLimited: string;
  failed: string;
}

export const IMAGES_TO_PDF_COPY: Record<'ka' | 'en', ImagesToPdfCopy> = {
  ka: {
    choose: 'აირჩიეთ ფოტოები ან გადმოიტანეთ ისინი აქ',
    formats: 'JPG, PNG, WebP · დიდი ფოტოები ატვირთვამდე ავტომატურად მცირდება',
    counterFree: (n, max) => `${n} / ${max} ფოტო (უფასო ლიმიტი)`,
    counterPlan: (n, max) => `${n} / ${max} ფოტო`,
    titleLabel: 'PDF-ის სათაური (არასავალდებულო)',
    titlePlaceholder: 'მაგ.: რესტორნის მენიუ',
    pages: 'PDF-ის გვერდები',
    page: (n) => `გვერდი ${n}`,
    moveEarlier: (n) => `გვერდი ${n}: წინ გადატანა`,
    moveLater: (n) => `გვერდი ${n}: უკან გადატანა`,
    remove: (n) => `გვერდი ${n}: წაშლა`,
    removeAll: 'ყველას წაშლა',
    orderHint: 'რიგის შესაცვლელად გადაიტანეთ ფოტო ან გამოიყენეთ ისრები.',
    create: 'PDF-ისა და QR კოდის შექმნა',
    preparing: 'ფოტოები მზადდება…',
    uploading: (percent) => `იტვირთება… ${percent}%`,
    building: 'PDF იქმნება…',
    done: (pages) => `PDF მზადაა: ${pages} გვერდი. QR კოდი უკვე ჩანს გადახედვაში.`,
    viewPdf: 'PDF-ის ნახვა / ჩამოტვირთვა',
    viewPhotos: 'ფოტოების გვერდის ნახვა',
    linkNote: 'QR კოდში PDF-ის მოკლე ბმულია: დასკანერებისას PDF პირდაპირ ტელეფონის ბრაუზერში გაიხსნება.',
    viewerNote: 'QR კოდში ფოტოების გვერდის ბმულია: დასკანერებისას ფოტოები მაშინვე ტელეფონის ბრაუზერში გაიხსნება, ფაილის ჩამოტვირთვის გარეშე. PDF იქვე, დამატებით ღილაკად რჩება.',
    stale: 'ფოტოები შეიცვალა. QR კოდის განსაახლებლად PDF ხელახლა შექმენით.',
    skippedType: (names) => `გამოტოვებულია (დაშვებულია მხოლოდ JPG, PNG ან WebP): ${names}`,
    skippedSize: (names, maxMb) => `გამოტოვებულია (${maxMb} MB-ზე დიდია): ${names}`,
    skippedEmpty: (names) => `გამოტოვებულია (ფაილი ცარიელია): ${names}`,
    upgradeTitle: (max) => `უფასოდ ერთ PDF-ში ${max} ფოტომდე შეგიძლიათ გააერთიანოთ.`,
    notAdded: (n) => `${n} ფოტო არ დაემატა.`,
    upgradeBody: (planMax) => `გეგმით ერთ PDF-ში ${planMax} ფოტომდე ჩაეტევა. ამას ემატება ვიდეოს ატვირთვა და მეტი საცავი.`,
    choosePlan: 'გეგმის არჩევა',
    planMaxReached: (max) => `ერთ PDF-ში მაქსიმუმ ${max} ფოტო ჩაეტევა.`,
    removeExtra: (n) => `PDF-ის შესაქმნელად წაშალეთ ${n} ფოტო.`,
    photoTooLarge: (n, maxMb) => `ფოტო №${n} ${maxMb} MB-ზე დიდია და ვერ შემცირდა. წაშალეთ ის ან სხვა ფაილით ჩაანაცვლეთ.`,
    invalidImage: (n) => `ფოტო №${n} ვერ გაიხსნა. წაშალეთ ის ან სხვა ფაილით ჩაანაცვლეთ.`,
    imageTooLarge: (maxMb) => `თითო ფოტო ${maxMb} MB-მდე უნდა იყოს.`,
    totalTooLarge: (maxMb) => `ფოტოები ჯამში ${maxMb} MB-ს აღემატება. წაშალეთ რამდენიმე ფოტო.`,
    pdfTooLarge: (maxMb) => `PDF ${maxMb} MB-ზე დიდი გამოვიდოდა. გამოიყენეთ ნაკლები ფოტო.`,
    storageFull: 'ფაილების საცავი სავსეა. ადგილის გასათავისუფლებლად დაუკავშირდით მხარდაჭერას.',
    inProgress: 'PDF უკვე იქმნება. ცოტა მოიცადეთ.',
    rateLimited: 'ატვირთვის ლიმიტი ამოიწურა. სცადეთ მოგვიანებით.',
    failed: 'PDF-ის შექმნა ვერ მოხერხდა. სცადეთ ხელახლა.',
  },
  en: {
    choose: 'Choose photos or drag them here',
    formats: 'JPG, PNG, WebP · large photos are shrunk automatically before upload',
    counterFree: (n, max) => `${n} / ${max} photos (free limit)`,
    counterPlan: (n, max) => `${n} / ${max} photos`,
    titleLabel: 'PDF title (optional)',
    titlePlaceholder: 'e.g. Restaurant menu',
    pages: 'PDF pages',
    page: (n) => `Page ${n}`,
    moveEarlier: (n) => `Move page ${n} earlier`,
    moveLater: (n) => `Move page ${n} later`,
    remove: (n) => `Remove page ${n}`,
    removeAll: 'Remove all',
    orderHint: 'Drag a photo or use the arrows to change the order.',
    create: 'Create the PDF and QR code',
    preparing: 'Preparing the photos…',
    uploading: (percent) => `Uploading… ${percent}%`,
    building: 'Creating the PDF…',
    done: (pages) => `Your PDF is ready: ${pages} ${plural(pages, 'page', 'pages')}. The QR code is already in the preview.`,
    viewPdf: 'View / download PDF',
    viewPhotos: 'Open the photo page',
    linkNote: 'The QR code holds a short link to the PDF: scanning it opens the PDF right in the phone browser.',
    viewerNote: 'The QR code holds the link to the photo page: scanning it shows the photos right away in the phone browser, with no file download. The PDF stays there as an extra button.',
    stale: 'The photos have changed. Create the PDF again to update the QR code.',
    skippedType: (names) => `Skipped (only JPG, PNG or WebP are allowed): ${names}`,
    skippedSize: (names, maxMb) => `Skipped (larger than ${maxMb} MB): ${names}`,
    skippedEmpty: (names) => `Skipped (empty file): ${names}`,
    upgradeTitle: (max) => `Free accounts can combine up to ${max} photos into one PDF.`,
    notAdded: (n) => `${n} ${plural(n, 'photo was', 'photos were')} not added.`,
    upgradeBody: (planMax) => `With a plan, up to ${planMax} photos fit in one PDF, plus video uploads and more storage.`,
    choosePlan: 'Choose a plan',
    planMaxReached: (max) => `Up to ${max} photos fit in one PDF.`,
    removeExtra: (n) => `Remove ${n} ${plural(n, 'photo', 'photos')} to create the PDF.`,
    photoTooLarge: (n, maxMb) => `Photo ${n} is larger than ${maxMb} MB and could not be shrunk. Remove it or replace it with another file.`,
    invalidImage: (n) => `Photo ${n} could not be opened. Remove it or replace it with another file.`,
    imageTooLarge: (maxMb) => `Each photo must be ${maxMb} MB or smaller.`,
    totalTooLarge: (maxMb) => `The photos together exceed ${maxMb} MB. Remove a few photos.`,
    pdfTooLarge: (maxMb) => `The PDF would exceed ${maxMb} MB. Use fewer photos.`,
    storageFull: 'Your file storage is full. Contact support to free up space.',
    inProgress: 'A PDF is already being created. Please wait.',
    rateLimited: 'Upload limit reached. Please try again later.',
    failed: 'The PDF could not be created. Please try again.',
  },
};
