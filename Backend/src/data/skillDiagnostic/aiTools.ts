/** Free skill diagnostic - track "ai-tools": working with AI assistants (8 questions, 3 skills). */
import { TrackDef } from './types';

export const aiToolsTrack: TrackDef = {
  id: 'ai-tools',
  title: { ka: 'AI ხელსაწყოები და პრომპტინგი', en: 'AI tools and prompting' },
  courseKeywords: ['ai', 'ხელოვნური ინტელექტ', 'პრომპტ', 'prompt', 'chatgpt', 'gpt', 'automation', 'ავტომატიზაც', 'ხელსაწყო'],
  skills: {
    prompting: {
      label: { ka: 'პრომპტის წერა', en: 'Writing prompts' },
      tip: { ka: 'ყოველ პრომპტში მიუთითე ამოცანა, კონტექსტი და სასურველი ფორმატი; დაამატე ერთი მაგალითი.', en: 'In every prompt state the task, the context and the output format; add one example.' },
    },
    understanding: {
      label: { ka: 'AI-ის მუშაობისა და ლიმიტების გაგება', en: 'Understanding how AI works and its limits' },
      tip: { ka: 'ფაქტები, რიცხვები და ციტატები ყოველთვის გადაამოწმე სანდო წყაროში.', en: 'Always check facts, numbers and quotes against a trusted source.' },
    },
    practice: {
      label: { ka: 'უსაფრთხო და ეფექტური გამოყენება', en: 'Safe and effective use' },
      tip: { ka: 'გამოიყენე AI პირველი ვერსიისთვის, ხოლო საბოლოო გადაწყვეტილება და გადამოწმება შენ დაიტოვე.', en: 'Use AI for the first draft, and keep the final decision and the checking for yourself.' },
    },
  },
  questions: [
    {
      id: 'ai-1', skill: 'prompting', correct: 0,
      text: { ka: 'რომელი პრომპტია უფრო ეფექტური?', en: 'Which prompt is more effective?' },
      options: { ka: ['„დაწერე 3 წინადადებიანი ანოტაცია დამწყები სტუდენტებისთვის, მეგობრული ტონით“', '„დაწერე რამე“', '„ანოტაცია“', '„ძალიან კარგად დაწერე“'], en: ['"Write a 3-sentence summary for beginner students, in a friendly tone"', '"Write something"', '"Summary"', '"Write it very well"'] },
    },
    {
      id: 'ai-2', skill: 'prompting', correct: 1,
      text: { ka: 'რას ნიშნავს few-shot პრომპტინგი?', en: 'What is few-shot prompting?' },
      options: { ka: ['მოდელს ვაძლევთ ერთი სიტყვით ბრძანებას', 'პრომპტში ვამატებთ რამდენიმე მაგალითს სასურველი შედეგის საჩვენებლად', 'რამდენიმე მოდელს ერთდროულად ვუშვებთ', 'პასუხის სიგრძეს ვზღუდავთ'], en: ['Giving the model a one-word command', 'Adding a few examples to the prompt to show the wanted result', 'Running several models at once', 'Limiting the length of the answer'] },
    },
    {
      id: 'ai-3', skill: 'prompting', correct: 2,
      text: { ka: 'რისთვის ვამატებთ პრომპტს როლს („იმოქმედე როგორც რედაქტორი“)?', en: 'Why add a role to a prompt ("act as an editor")?' },
      options: { ka: ['მოდელის სიჩქარის გასაზრდელად', 'ხარჯის შესამცირებლად', 'კონტექსტისა და სტილის დასაზუსტებლად', 'ფაქტების გადამოწმებისთვის'], en: ["To make the model faster", 'To lower the cost', 'To set the context and style more precisely', 'To fact-check the answer'] },
    },
    {
      id: 'ai-4', skill: 'understanding', correct: 0,
      text: { ka: 'რა არის „ჰალუცინაცია“ AI-ის კონტექსტში?', en: 'What is a "hallucination" in the context of AI?' },
      options: { ka: ['თავდაჯერებულად ნათქვამი, მაგრამ არასწორი ან გამოგონილი პასუხი', 'კომპიუტერის გადახურება', 'ახალი ფუნქციის სახელი', 'ინტერნეტთან კავშირის გაწყვეტა'], en: ['A confident answer that is wrong or made up', 'A computer overheating', 'The name of a new feature', 'Losing the internet connection'] },
    },
    {
      id: 'ai-5', skill: 'understanding', correct: 1,
      text: { ka: 'როგორ აგენერირებს ტექსტს დიდი ენობრივი მოდელი?', en: 'How does a large language model generate text?' },
      options: { ka: ['ეძებს მზა პასუხს ბაზაში სიტყვა-სიტყვით', 'წინასწარმეტყველებს შემდეგ ტოკენს გაწვრთნისას ნასწავლი კანონზომიერებით', 'ინტერნეტში ეკითხება ადამიანებს', 'ყოველ ჯერზე ახალ ენას იგონებს'], en: ['It looks up a ready answer word for word in a database', 'It predicts the next token from patterns learned in training', 'It asks people on the internet', 'It invents a new language every time'] },
    },
    {
      id: 'ai-6', skill: 'understanding', correct: 0,
      text: { ka: 'რატომ უნდა გადაამოწმო AI-ის მიერ დასახელებული ფაქტები?', en: 'Why should you check facts named by an AI?' },
      options: { ka: ['შეიძლება მოძველებული ან არასწორი იყოს', 'იმიტომ, რომ AI არასდროს ცდება', 'იმიტომ, რომ ფაქტები არ აქვს', 'გადამოწმება საჭირო არ არის'], en: ['They may be outdated or wrong', 'Because AI never makes mistakes', 'Because it has no facts', 'Checking is never needed'] },
    },
    {
      id: 'ai-7', skill: 'practice', correct: 3,
      text: { ka: 'რა არ უნდა ჩასვა საჯარო AI ჩატში?', en: 'What should you never paste into a public AI chat?' },
      options: { ka: ['საჯარო სიახლის ტექსტი', 'საკუთარი ნაწერის გასაუმჯობესებელი აბზაცი', 'მისალმების ტექსტი', 'პაროლები და კლიენტების პირადი მონაცემები'], en: ['The text of a public news item', 'A paragraph of your own writing to improve', 'A greeting text', 'Passwords and clients\' personal data'] },
    },
    {
      id: 'ai-8', skill: 'practice', correct: 0,
      text: { ka: 'რომელია AI-ის გამოყენების ყველაზე კარგი პრაქტიკა?', en: 'What is the best practice for using AI?' },
      options: { ka: ['პირველი ვერსიის მომზადება AI-ით, შემდეგ ადამიანის მიერ გადამოწმება და გამართვა', 'AI-ის პასუხის უცვლელად გამოქვეყნება', 'AI-ის დავალების სრულად გადაბარება შემოწმების გარეშე', 'AI-ს არასდროს გამოყენება'], en: ['Prepare a first draft with AI, then have a person check and refine it', "Publish the AI's answer unchanged", 'Hand over the whole task without checking', 'Never use AI at all'] },
    },
  ],
};
