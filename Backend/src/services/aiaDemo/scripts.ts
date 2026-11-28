/**
 * Aia demo — fixed copy for the stage buttons, so the opening and the "free
 * dialogue" invitation can never go off-script and cost nothing (no model call),
 * and a scripted fallback for the design scene if the model is unavailable
 * on the day. Georgian, spoken aloud: short sentences, no prices, no "free trial"
 * wording (config/courseCopyStandards.ts, enforced by a test).
 * Exports: WHO_SCRIPT, FREE_SCRIPT, DESIGN_GUEST_MESSAGE, DESIGN_FALLBACK.
 */
import { Canvas } from './canvas';

// Scene 1 - "Who is Aia? (CDC architecture)".
export const WHO_SCRIPT =
  'გამარჯობათ, მე ვარ აია, CDC-ის ლეგო-არქიტექტორი. CDC არის ერთიანი სასწავლო და სამუშაო პლატფორმა: კურსები და ლაივ ტრენინგები, პროქტორინგიანი გამოცდები, AI ხელსაწყოები, მაღაზია, გიგები და ვაკანსიები. ჯერ ვამოწმებ, რა იცით უკვე, და თქვენ ირჩევთ ორ გზას შორის: მსუბუქი, მარტივი ტესტი და მიზნის დასახელება სწრაფი სტარტისთვის, ან დეტალური ტესტირება, რომელსაც გირჩევთ, რადგან ის ზუსტ ხარვეზებს პოულობს და კურსში მხოლოდ საჭირო მასალა მოხვდება. ამის საფუძველზე პერსონალურ კურსს ვაწყობ მზა მოდულებისგან, როგორც ლეგოს. ბოლოს გელით გამოცდა, QR სერტიფიკატი და ციფრული პასპორტი.';

// Scene 3 - free dialogue / jury question.
export const FREE_SCRIPT = 'კარგი, გისმენთ. დამისვით ნებისმიერი კითხვა ან მითხარით, რისი სწავლა გსურთ, და მარჯვნივ თქვენს კურსს ავაგებ.';

// Scene 2 - what the "guest" says (shown in the subtitles and sent to the model as a normal turn).
export const DESIGN_GUEST_MESSAGE =
  'მე უკვე ვიცი Adobe Photoshop და მინდა ვისწავლო გრაფიკული დიზაინი AI-ით. კვირაში სამ დღეს შემიძლია სწავლა, დღეში ორმოცი წუთი.';

// Used only when the model cannot answer the design scene (see aiaDemoService.ts).
export const DESIGN_FALLBACK: { say: string; canvas: Canvas } = {
  say: 'მშვენიერია, Photoshop-ის ცოდნას ვცნობ და ამ მოდულებს გამოვტოვებ, ამიტომ დრო დაგიზოგდებათ. გავარკვიოთ ერთი რამ: გიცდიათ თუ არა სურათის გენერაცია პრომპტით? ამასობაში თქვენი პირველი ხუთი მოდული უკვე მარჯვნივ ავაწყვე.',
  canvas: {
    diagnosticMode: 'light',
    diagnostic: [
      { topic: 'Adobe Photoshop', status: 'confirmed', note: 'ცოდნა დადასტურებულია, ბაზისური მოდულები გამოტოვებულია - დრო დაიზოგა' },
      { topic: 'ფენები და ნიღბები', status: 'confirmed', note: 'მუშაობს თავისუფლად' },
      { topic: 'სურათის გენერაცია AI-ით', status: 'gap', note: 'ჯერ არ შემოწმებულა' },
      { topic: 'პრომპტინგი დიზაინისთვის', status: 'gap', note: 'ჯერ არ შემოწმებულა' },
    ],
    profile: { goal: 'გრაფიკული დიზაინი AI-ით', adjacentTool: 'Figma AI ფუნქციებით', daysPerWeek: 3, minutesPerSession: 40 },
    modules: [
      { title: 'AI ხელსაწყოები გრაფიკოსისთვის: მიმოხილვა', minutes: 40, resource: { kind: 'video', title: 'AI დიზაინის ხელსაწყოების რუკა' }, toolKey: null, practice: 'აირჩიეთ ორი ხელსაწყო თქვენი მიმართულებისთვის და ჩამოწერეთ, რას გამოიყენებთ.' },
      { title: 'პრომპტინგი გამოსახულებისთვის', minutes: 40, resource: { kind: 'text', title: 'ვიზუალური პრომპტის ფორმულა' }, toolKey: null, practice: 'დაწერეთ სამი პრომპტი ერთი პროდუქტისთვის და შეადარეთ შედეგები.' },
      { title: 'Figma: AI ფუნქციები', minutes: 40, resource: { kind: 'video', title: 'Figma-ს სწრაფი დაწყება AI-ით' }, toolKey: 'figma', practice: 'გააკეთეთ ერთი ბანერის სამი ვარიანტი.' },
      { title: 'AI და Photoshop ერთ პროცესში', minutes: 40, resource: { kind: 'video', title: 'ჰიბრიდული სამუშაო პროცესი' }, toolKey: 'photoshop', practice: 'AI-ით დაგენერირებული სურათი დაამუშავეთ Photoshop-ში.' },
      { title: 'პრაქტიკული პროექტი: ბრენდის ვიზუალური ნაკრები', minutes: 80, resource: { kind: 'text', title: 'პროექტის ბრიფი და შეფასების კრიტერიუმები' }, toolKey: null, practice: 'შექმენით ლოგოს, ფერებისა და სოციალური პოსტების ერთიანი ნაკრები.' },
    ],
    showFinale: true,
  },
};
