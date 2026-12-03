/** Free skill diagnostic - track "programming": coding and web basics (8 questions, 3 skills). */
import { TrackDef } from './types';

export const programmingTrack: TrackDef = {
  id: 'programming',
  title: { ka: 'პროგრამირება და ვებ-დეველოპმენტი', en: 'Programming and web development' },
  courseKeywords: ['პროგრამ', 'კოდ', 'ვებ', 'python', 'javascript', 'web', 'development', 'coding', 'frontend', 'backend', 'დეველოპ'],
  skills: {
    logic: {
      label: { ka: 'ლოგიკა: ცვლადები, პირობები, ციკლები', en: 'Logic: variables, conditions, loops' },
      tip: { ka: 'ამოხსენი 10 პატარა ამოცანა ციკლებზე და პირობებზე — და თითოეული ხელით გაიმეორე ქაღალდზე.', en: 'Solve 10 small exercises on loops and conditions - and trace each one by hand on paper.' },
    },
    web: {
      label: { ka: 'ვებ: HTML, CSS, HTTP', en: 'Web: HTML, CSS, HTTP' },
      tip: { ka: 'ააწყვე ერთგვერდიანი საიტი ნულიდან: სტრუქტურა HTML-ით, სტილი CSS-ით.', en: 'Build a one-page site from scratch: structure with HTML, style with CSS.' },
    },
    tools: {
      label: { ka: 'ხელსაწყოები: Git და გამართვა', en: 'Tools: Git and debugging' },
      tip: { ka: 'გამოიყენე Git ყოველ პატარა პროექტზე და ისწავლე შეცდომის შეტყობინების წაკითხვა.', en: 'Use Git on every small project and learn to read an error message.' },
    },
  },
  questions: [
    {
      id: 'prog-1', skill: 'logic', correct: 1,
      text: { ka: 'რა მნიშვნელობა აქვს x-ს ამ კოდის შემდეგ? x = 3; x = x + 2', en: 'What is the value of x after this code? x = 3; x = x + 2' },
      options: { ka: ['3', '5', '32', 'შეცდომა'], en: ['3', '5', '32', 'An error'] },
    },
    {
      id: 'prog-2', skill: 'logic', correct: 0,
      text: { ka: 'რას აკეთებს for ციკლი?', en: 'What does a for loop do?' },
      options: { ka: ['იმეორებს კოდის ბლოკს რამდენჯერმე', 'ინახავს ფაილს', 'აჩერებს პროგრამას ერთხელ და სამუდამოდ', 'ქმნის ახალ ფუნქციას ყოველთვის'], en: ['Repeats a block of code several times', 'Saves a file', 'Stops the program once and for all', 'Always creates a new function'] },
    },
    {
      id: 'prog-3', skill: 'logic', correct: 1,
      text: { ka: 'რას დააბრუნებს გამოსახულება: (5 > 3) && (2 > 4)?', en: 'What does the expression (5 > 3) && (2 > 4) return?' },
      options: { ka: ['true', 'false', 'შეცდომას', 'undefined'], en: ['true', 'false', 'An error', 'undefined'] },
    },
    {
      id: 'prog-4', skill: 'web', correct: 0,
      text: { ka: 'რომელი ენა განსაზღვრავს ვებგვერდის სტრუქტურას?', en: 'Which language defines the structure of a web page?' },
      options: { ka: ['HTML', 'CSS', 'SQL', 'Bash'], en: ['HTML', 'CSS', 'SQL', 'Bash'] },
    },
    {
      id: 'prog-5', skill: 'web', correct: 2,
      text: { ka: 'რომელი CSS თვისება ცვლის ტექსტის ფერს?', en: 'Which CSS property changes the color of text?' },
      options: { ka: ['font-style', 'background', 'color', 'text-size'], en: ['font-style', 'background', 'color', 'text-size'] },
    },
    {
      id: 'prog-6', skill: 'web', correct: 1,
      text: { ka: 'რას ნიშნავს HTTP სტატუსი 404?', en: 'What does the HTTP status 404 mean?' },
      options: { ka: ['მოთხოვნა წარმატებულია', 'რესურსი ვერ მოიძებნა', 'სერვერის შიდა შეცდომაა', 'წვდომა აკრძალულია პაროლის გამო'], en: ['The request succeeded', 'The resource was not found', 'The server had an internal error', 'Access is forbidden because of a password'] },
    },
    {
      id: 'prog-7', skill: 'tools', correct: 0,
      text: { ka: 'რას აკეთებს git commit?', en: 'What does git commit do?' },
      options: { ka: ['ინახავს მონიშნული ცვლილებების ანაბეჭდს ლოკალურ ისტორიაში', 'აგზავნის კოდს ყველა მომხმარებელთან', 'შლის წინა ვერსიებს', 'ხსნის ახალ პროგრამას'], en: ['Saves a snapshot of the staged changes in the local history', 'Sends the code to every user', 'Deletes earlier versions', 'Opens a new program'] },
    },
    {
      id: 'prog-8', skill: 'tools', correct: 0,
      text: { ka: 'რა არის ბაგი (bug)?', en: 'What is a bug?' },
      options: { ka: ['შეცდომა კოდში, რომელიც არასწორ ქცევას იწვევს', 'ახალი ფუნქცია', 'კომპიუტერული ვირუსის სახელი', 'ფაილის გაფართოება'], en: ['A defect in the code that causes wrong behavior', 'A new feature', 'The name of a computer virus', 'A file extension'] },
    },
  ],
};
