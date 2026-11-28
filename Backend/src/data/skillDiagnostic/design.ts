/** Free skill diagnostic - track "design": graphic design and AI tools (8 questions, 3 skills). */
import { TrackDef } from './types';

export const designTrack: TrackDef = {
  id: 'design',
  title: { ka: 'გრაფიკული დიზაინი და AI ხელსაწყოები', en: 'Graphic design and AI tools' },
  courseKeywords: ['დიზაინ', 'გრაფიკ', 'design', 'graphic', 'figma', 'photoshop', 'illustrator', 'canva', 'ილუსტრ'],
  skills: {
    principles: {
      label: { ka: 'კომპოზიცია, ფერი და ტიპოგრაფია', en: 'Composition, color and typography' },
      tip: { ka: 'ივარჯიშე ერთ პოსტერზე: ერთი ფონტი, ორი ფერი, მკაფიო სათაური — და შეადარე კონტრასტი.', en: 'Practice on one poster: one font, two colors, a clear headline - and check the contrast.' },
    },
    tools: {
      label: { ka: 'ფორმატები და ხელსაწყოების საფუძვლები', en: 'File formats and tool basics' },
      tip: { ka: 'ისწავლე განსხვავება ვექტორსა და რასტრს შორის და გაიმეორე ექსპორტი სხვადასხვა ფორმატში.', en: 'Learn the difference between vector and raster, and repeat exporting in different formats.' },
    },
    ai: {
      label: { ka: 'AI გამოყენება დიზაინში', en: 'Using AI in design' },
      tip: { ka: 'დაწერე პრომპტი სტრუქტურით: ობიექტი, სტილი, განათება, კომპოზიცია — და ყოველ ჯერზე ერთი პარამეტრი შეცვალე.', en: 'Write prompts with a structure: subject, style, lighting, composition - and change one parameter at a time.' },
    },
  },
  questions: [
    {
      id: 'design-1', skill: 'principles', correct: 0,
      text: { ka: 'რომელი ფერები არის კომპლემენტარული (ფერთა წრეზე ერთმანეთის პირდაპირ მოპირდაპირე)?', en: 'Which colors are complementary (directly opposite each other on the color wheel)?' },
      options: { ka: ['წითელი და მწვანე', 'წითელი და ნარინჯისფერი', 'ლურჯი და იისფერი', 'ყვითელი და ნარინჯისფერი'], en: ['Red and green', 'Red and orange', 'Blue and purple', 'Yellow and orange'] },
    },
    {
      id: 'design-2', skill: 'principles', correct: 0,
      text: { ka: 'რა არის კერნინგი ტიპოგრაფიაში?', en: 'What is kerning in typography?' },
      options: { ka: ['მანძილი ასოების ცალკეულ წყვილებს შორის', 'სტრიქონებს შორის მანძილი', 'ფონტის სისქე', 'ტექსტის გასწორება'], en: ['The spacing between individual pairs of letters', 'The spacing between lines', 'The weight of the font', 'The alignment of the text'] },
    },
    {
      id: 'design-3', skill: 'principles', correct: 0,
      text: { ka: 'რატომ არის მნიშვნელოვანი კონტრასტი ტექსტსა და ფონს შორის?', en: 'Why does the contrast between text and background matter?' },
      options: { ka: ['იმიტომ, რომ ტექსტი იკითხებოდეს', 'იმიტომ, რომ ფაილი მცირე იყოს', 'იმიტომ, რომ ბეჭდვა იაფი იყოს', 'იმიტომ, რომ ანიმაცია სწრაფი იყოს'], en: ['So that the text stays readable', 'So that the file stays small', 'So that printing is cheaper', 'So that animation runs faster'] },
    },
    {
      id: 'design-4', skill: 'tools', correct: 0,
      text: { ka: 'რომელი ფორმატია ვექტორული და იცვლის ზომას ხარისხის დაკარგვის გარეშე?', en: 'Which format is vector-based and scales without losing quality?' },
      options: { ka: ['SVG', 'JPG', 'PNG', 'GIF'], en: ['SVG', 'JPG', 'PNG', 'GIF'] },
    },
    {
      id: 'design-5', skill: 'tools', correct: 0,
      text: { ka: 'რისთვის არის განკუთვნილი RGB ფერთა მოდელი?', en: 'What is the RGB color model meant for?' },
      options: { ka: ['ეკრანებისთვის', 'ოფსეტური ბეჭდვისთვის', 'ქარგვისთვის', 'მხოლოდ ფოტოქაღალდისთვის'], en: ['Screens', 'Offset printing', 'Embroidery', 'Photo paper only'] },
    },
    {
      id: 'design-6', skill: 'tools', correct: 0,
      text: { ka: 'რას აკეთებს ფენები (layers) დიზაინის პროგრამაში?', en: 'What do layers do in a design program?' },
      options: { ka: ['ალაგებენ ერთმანეთზე დაწყობილ ელემენტებს და განსაზღვრავენ მათ თანმიმდევრობას', 'ამცირებენ ფაილის ზომას ავტომატურად', 'ცვლიან ფერთა მოდელს', 'ბეჭდავენ დოკუმენტს'], en: ['They organize stacked elements and set their order', 'They shrink the file size automatically', 'They change the color model', 'They print the document'] },
    },
    {
      id: 'design-7', skill: 'ai', correct: 0,
      text: { ka: 'რა ხდის ტექსტიდან-სურათის პრომპტს უფრო ზუსტს?', en: 'What makes a text-to-image prompt more precise?' },
      options: { ka: ['ობიექტის, სტილის, განათებისა და კომპოზიციის მითითება', 'ერთი სიტყვის დაწერა', 'ძალიან გრძელი შემთხვევითი ტექსტი', 'მხოლოდ დიდი ასოების გამოყენება'], en: ['Naming the subject, style, lighting and composition', 'Writing a single word', 'Writing a very long random text', 'Using capital letters only'] },
    },
    {
      id: 'design-8', skill: 'ai', correct: 0,
      text: { ka: 'რა უნდა შეამოწმო, სანამ AI-ით შექმნილ სურათს კომერციულად გამოიყენებ?', en: 'What should you check before using an AI-generated image commercially?' },
      options: { ka: ['ხელსაწყოს ლიცენზიისა და გამოყენების პირობები', 'არაფერი — AI სურათები ყოველთვის თავისუფალია', 'მხოლოდ ფაილის ზომა', 'მხოლოდ ფერთა პროფილი'], en: ["The tool's license and terms of use", 'Nothing - AI images are always free to use', 'Only the file size', 'Only the color profile'] },
    },
  ],
};
