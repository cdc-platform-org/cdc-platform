-- Web-programming starter knowledge for Aia (HTML5, CSS3, JavaScript ES6+, Git, the Code / SQL studio): DATA ONLY, no schema change.
-- Generated from services/knowledgeBase/webProgrammingSeed.ts (the test keeps them identical). VERIFIED (= PUBLISHED) and PUBLIC,
-- in the existing folder programming-web. Idempotent: a document that already exists (also one an admin edited or trashed) is left alone.

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl", "sourceDomain")
SELECT '8b3d0f21-5c2e-4a7b-9d4f-2e3f4a5b6c01', 'web-programming/01-html5-semantics.md', 0, 1, '# HTML5: სემანტიკური მარკირება (Semantic HTML)

HTML (HyperText Markup Language) აღწერს ვებგვერდის სტრუქტურას და შინაარსის მნიშვნელობას; გარეგნობა CSS-ის საქმეა, ქცევა - JavaScript-ის.

## დოკუმენტის ჩონჩხი
- <!DOCTYPE html> - ბრაუზერს ეუბნება, რომ ეს თანამედროვე HTML დოკუმენტია.
- <html lang="ka"> - გვერდის ენა (ეკრანის წამკითხველებისა და საძიებო სისტემებისთვის).
- <head> - მეტამონაცემები: <meta charset="utf-8">, <meta name="viewport" content="width=device-width, initial-scale=1">, <title>, CSS-ის <link>.
- <body> - ყველაფერი, რაც მომხმარებელს ეჩვენება.

## სემანტიკური ელემენტები (div-ის ნაცვლად)
- <header> - გვერდის ან სექციის თავი (ლოგო, სათაური).
- <nav> - ძირითადი ნავიგაციის ბმულები.
- <main> - გვერდის მთავარი შინაარსი, ერთხელ გვერდზე.
- <section> - თემატური ნაწილი, ჩვეულებრივ საკუთარი სათაურით.
- <article> - დამოუკიდებელი შინაარსი (სტატია, პოსტი, ბარათი).
- <aside> - დამატებითი, გვერდითი ინფორმაცია.
- <footer> - ქვედა ნაწილი (კონტაქტი, საავტორო უფლებები).
- <figure> და <figcaption> - სურათი ან დიაგრამა წარწერით.
- სათაურები <h1>-დან <h6>-მდე იერარქიულად: გვერდზე ერთი <h1>, დონეები არ გამოტოვო.

## ტექსტი, ბმულები, სურათები
- <p> აბზაცი, <strong> მნიშვნელოვანი, <em> აქცენტი, <ul>/<ol>/<li> სიები.
- <a href="..."> ბმული; გარე ბმულზე target="_blank" მხოლოდ rel="noopener noreferrer"-თან ერთად.
- <img src="..." alt="..."> - alt აუცილებელია: აღწერს სურათს მათთვის, ვინც მას ვერ ხედავს; დეკორატიულ სურათს alt="".

## ფორმები
- <form>, <label for="id">, <input type="email|password|number|date|checkbox|radio">, <textarea>, <select>, <button type="submit">.
- ყველა ველს თავისი <label> სჭირდება; required, minlength, pattern ბრაუზერშივე ამოწმებს მონაცემს (სერვერზე შემოწმება მაინც სავალდებულოა).

## ხელმისაწვდომობა (Accessibility)
- ჯერ სწორი ელემენტი (<button>, <nav>), მერე ARIA ატრიბუტები; ღილაკი არის <button>, არა დაწკაპებადი <div>.
- გვერდი კლავიატურით უნდა იმართებოდეს (Tab), ფოკუსი კი ჩანდეს.

## პრაქტიკა
ააწყვე პორტფოლიოს გვერდი: <header> სახელით, <nav> სამი ბმულით, <main>-ში ორი <section> (შესახებ, პროექტები) და პროექტები როგორც <article>, ბოლოს <footer>. შეამოწმე Code სტუდიაში (/dashboard/tools/code-studio).

English terms: semantic HTML, document outline, landmark elements, alt text, form label, accessibility (a11y).', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'programming-web'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'TUTORIAL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'HTML5: სემანტიკური მარკირება', 'https://developer.mozilla.org/en-US/docs/Web/HTML', 'developer.mozilla.org'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'web-programming/01-html5-semantics.md');

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl", "sourceDomain")
SELECT '8b3d0f21-5c2e-4a7b-9d4f-2e3f4a5b6c02', 'web-programming/02-css3-flexbox-grid-responsive.md', 0, 1, '# CSS3: Flexbox, Grid და რესპონსიული დიზაინი (Responsive Design)

CSS (Cascading Style Sheets) განსაზღვრავს, როგორ გამოიყურება HTML: ფერები, შრიფტები, დაშორებები და განლაგება (layout).

## საფუძვლები
- სელექტორები: ელემენტი (p), კლასი (.card), id (#main), შვილი (nav > a), მდგომარეობა (a:hover, button:focus-visible).
- კასკადი და სპეციფიკურობა (specificity): id > კლასი > ელემენტი; ბოლოს დაწერილი წესი იმარჯვებს თანაბრისას.
- Box model: content + padding + border + margin. box-sizing: border-box; სიგანეში padding-სა და border-საც ითვლის.
- ცვლადები (custom properties): :root { --brand: #6d28d9; } და color: var(--brand);
- ერთეულები: px (ფიქსირებული), rem (root შრიფტის მიმართ), %, vw/vh (ეკრანის მიმართ), fr (Grid-ის თავისუფალი ნაწილი).

## Flexbox - ერთ ღერძზე განლაგება
- display: flex; flex-direction: row | column;
- justify-content - მთავარ ღერძზე (flex-start, center, space-between);
- align-items - განივ ღერძზე (stretch, center);
- gap: 1rem; - დაშორება ელემენტებს შორის; flex-wrap: wrap; - გადატანა ახალ ხაზზე;
- flex: 1; - ელემენტი თავისუფალ ადგილს იკავებს.
გამოყენება: ნავიგაციის ზოლი, ღილაკების რიგი, ბარათის შიგნით ელემენტების განლაგება.

## Grid - ორ ღერძზე განლაგება (სტრიქონები და სვეტები)
- display: grid; grid-template-columns: repeat(3, 1fr);
- grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); - რამდენი სვეტიც ეტევა, მედია-მოთხოვნის გარეშე;
- grid-template-areas: "header header" "sidebar main"; - გვერდის ზონები სახელებით;
- gap, grid-column: span 2; - ელემენტი ორ სვეტზე.
გამოყენება: მთლიანი გვერდის სქემა, ბარათების გალერეა.
წესი: ერთი მიმართულება - Flexbox; სტრიქონები და სვეტები ერთად - Grid.

## რესპონსიული დიზაინი
- ჯერ მობილური (mobile-first): საბაზო სტილი პატარა ეკრანისთვის, დიდისთვის - @media (min-width: 768px) { ... }.
- <meta name="viewport" ...> HTML-ში აუცილებელია, თორემ მობილური გვერდს დაპატარავებს.
- სურათები: img { max-width: 100%; height: auto; }.
- სითხოვანი ზომები: width: min(100%, 72rem); font-size: clamp(1rem, 2.5vw, 1.25rem);
- შეამოწმე ბრაუზერის DevTools-ის მოწყობილობის რეჟიმში (device toolbar).

## პრაქტიკა
ბარათების გალერეა: Grid-ით repeat(auto-fit, minmax(220px, 1fr)), ბარათის შიგნით Flexbox (column), ზემოთ ნავიგაცია Flexbox-ით და space-between. Code სტუდიაში (/dashboard/tools/code-studio) ცოცხალ preview-ში ნახე, როგორ იცვლება ეკრანის სიგანესთან ერთად.

English terms: selector, specificity, box model, flexbox, CSS grid, media query, mobile-first, viewport, fluid typography.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'programming-web'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'TUTORIAL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'CSS3: Flexbox, Grid და რესპონსიული დიზაინი', 'https://developer.mozilla.org/en-US/docs/Web/CSS', 'developer.mozilla.org'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'web-programming/02-css3-flexbox-grid-responsive.md');

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl", "sourceDomain")
SELECT '8b3d0f21-5c2e-4a7b-9d4f-2e3f4a5b6c03', 'web-programming/03-javascript-es6-dom-fetch.md', 0, 1, '# JavaScript ES6+: თანამედროვე სინტაქსი, DOM და Fetch API

JavaScript გვერდს ქცევას აძლევს: რეაგირებს მომხმარებლის მოქმედებაზე, ცვლის გვერდს და სერვერიდან მონაცემებს იღებს.

## თანამედროვე სინტაქსი (ES6+)
- const (არ გადაინიშნება) და let (ბლოკის ფარგლებში); var-ს აღარ ვიყენებთ.
- arrow ფუნქცია: const sum = (a, b) => a + b;
- template literal: `გამარჯობა, ${name}!`
- დესტრუქტურიზაცია: const { title, price } = product; const [first, second] = list;
- spread / rest: const all = [...a, ...b]; const copy = { ...user, age: 20 };
- მასივის მეთოდები: map (გარდაქმნა), filter (გაფილტვრა), find, reduce (დაჯამება), forEach.
- მოდულები: export function x() {} და import { x } from ''./x.js''; (<script type="module">).
- optional chaining და ??: user?.address?.city ?? ''უცნობია''.
- შედარება ყოველთვის === (მკაცრი), არა ==.

## DOM (Document Object Model)
- ელემენტის პოვნა: document.querySelector(''.card''), document.querySelectorAll(''li'').
- შეცვლა: el.textContent = ''ტექსტი''; el.classList.add(''active''); el.setAttribute(''aria-expanded'', ''true'');
- შექმნა: const li = document.createElement(''li''); list.append(li);
- მოვლენები: button.addEventListener(''click'', (event) => { ... }); ფორმისთვის ''submit'' და event.preventDefault().
- უსაფრთხოება: მომხმარებლის ტექსტი ჩასვი textContent-ით; innerHTML მხოლოდ საკუთარ, სანდო HTML-ზე (თორემ XSS).

## ასინქრონულობა და Fetch API
- Promise - მომავალი შედეგი; async / await მას კითხვადს ხდის.
- მაგალითი:
  async function loadUsers() {
    try {
      const response = await fetch(''https://jsonplaceholder.typicode.com/users'');
      if (!response.ok) throw new Error(''HTTP '' + response.status);
      const users = await response.json();
      return users;
    } catch (error) {
      console.error(error);
      return [];
    }
  }
- fetch შეცდომას აგდებს მხოლოდ ქსელის პრობლემაზე: 404/500-ზე response.ok შეამოწმე თავად.
- POST: fetch(url, { method: ''POST'', headers: { ''Content-Type'': ''application/json'' }, body: JSON.stringify(data) }).
- ჩატვირთვის დროს აჩვენე "იტვირთება...", შეცდომისას - გასაგები შეტყობინება.

## პრაქტიკა
"სამუშაოების სია" (to-do): ფორმა ამატებს <li>-ს, დაწკაპება მონიშნავს შესრულებულად, ფილტრი (ყველა / შესრულებული) filter-ით. მეორე ეტაპზე Fetch-ით ჩატვირთე სია საჯარო API-დან. ცადე Code სტუდიაში (/dashboard/tools/code-studio).

English terms: ES6, const/let, arrow function, template literal, destructuring, spread, DOM, event listener, Promise, async/await, Fetch API, JSON.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'programming-web'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'TUTORIAL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'JavaScript ES6+: DOM და Fetch API', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript', 'developer.mozilla.org'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'web-programming/03-javascript-es6-dom-fetch.md');

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl", "sourceDomain")
SELECT '8b3d0f21-5c2e-4a7b-9d4f-2e3f4a5b6c04', 'web-programming/04-git-and-project-structure.md', 0, 1, '# Git და ვებპროექტის სტრუქტურა

Git ვერსიების კონტროლის სისტემაა: ინახავს პროექტის ისტორიას, ცვლილებას დაბრუნებადს ხდის და გუნდს ერთ კოდზე მუშაობის საშუალებას აძლევს.

## ძირითადი ბრძანებები
- git init - საქაღალდეში ახალი რეპოზიტორია; git clone <url> - არსებულის ასლი.
- git status - რა შეიცვალა; git diff - ზუსტად რა ხაზები.
- git add <ფაილი> - ცვლილების მომზადება (staging); git commit -m "აღწერა" - ისტორიაში ჩაწერა.
- git log --oneline - ისტორია მოკლედ.
- განშტოებები (branch): git switch -c feature/menu - ახალი ბრენჩი; git switch main - დაბრუნება; git merge feature/menu - შერწყმა.
- დისტანციური რეპოზიტორია (remote): git push -u origin feature/menu, git pull.
- კომიტის კარგი აღწერა: მოკლე, ბრძანებითი ("Add contact form validation"), ერთი ლოგიკური ცვლილება ერთ კომიტში.

## .gitignore
რეპოზიტორიაში არ ინახება: node_modules/, build-ის შედეგი (dist/, build/), .env და ნებისმიერი პაროლი ან API გასაღები, ოპერაციული სისტემის ფაილები (.DS_Store).

## კონფლიქტი (merge conflict)
როცა ორი ბრენჩი ერთსა და იმავე ხაზს ცვლის, Git მონიშნავს <<<<<<< ======= >>>>>>> ნიშნებით: დატოვე სწორი ვერსია, წაშალე ნიშნები, მერე git add და git commit.

## ვებპროექტის სტრუქტურა (მარტივი პროექტი)
my-site/
  index.html
  css/style.css
  js/main.js
  assets/images/
  README.md
  .gitignore
- სახელები პატარა ასოებით და დეფისით (about-us.html), ჰარის გარეშე.
- README.md: რა არის პროექტი, როგორ გაიშვას, ვინ არის ავტორი.
- რამდენიმე JS ფაილის დროს - მოდულები (import / export); დიდ პროექტში ჩნდება package.json (npm) და src/ საქაღალდე.

## პრაქტიკა
შექმენი my-site სტრუქტურა, git init, პირველი კომიტი, მერე ბრენჩზე feature/contact დაამატე საკონტაქტო ფორმა, დააკომიტე და შეურწყე main-ს.

English terms: version control, repository, commit, staging area, branch, merge, merge conflict, remote, push, pull, .gitignore, README.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'programming-web'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'TUTORIAL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'Git და ვებპროექტის სტრუქტურა', 'https://git-scm.com/doc', 'git-scm.com'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'web-programming/04-git-and-project-structure.md');

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl", "sourceDomain")
SELECT '8b3d0f21-5c2e-4a7b-9d4f-2e3f4a5b6c05', 'web-programming/05-cdc-code-sql-studio.md', 0, 1, '# CDC Code და SQL სტუდია: ვებპროგრამირების პრაქტიკა ბრაუზერში

პლატფორმის სამუშაო სივრცე: /dashboard/tools/code-studio. ინსტალაცია არ სჭირდება - სტუდენტი კოდს პირდაპირ ბრაუზერში წერს და უშვებს.

## რას აკეთებს
- Frontend რეჟიმი: HTML, CSS და JavaScript ცალ-ცალკე ველებში და ცოცხალი შედეგი (live preview) იმავე ეკრანზე.
- SQL რეჟიმი: SELECT, WHERE, JOIN, GROUP BY და სხვა მოთხოვნები სასწავლო ცხრილებზე.
- ნამუშევრის ატვირთვა მიმდინარე გაკვეთილის დავალებაზე.

## როგორ იყენებს აია
- ვებპროგრამირების კურსის ყოველ პრაქტიკულ ნაბიჯში (HTML5 სემანტიკა, CSS Flexbox / Grid, JavaScript DOM / Fetch) აია სტუდენტს სთავაზობს, რომ დავალება ამ სტუდიაში შეასრულოს: /dashboard/tools/code-studio.
- რეკომენდებული თანმიმდევრობა: 1) HTML სემანტიკური ჩონჩხი; 2) CSS განლაგება და რესპონსიულობა; 3) JavaScript ინტერაქცია და მონაცემების ჩატვირთვა; 4) Git და პროექტის სტრუქტურა საკუთარ კომპიუტერზე; 5) SQL საფუძვლები.
- სრული პროექტისთვის (რამდენიმე ფაილი, Git) სტუდენტი შემდეგ ეტაპზე გადადის VS Code-ზე და Git-ზე საკუთარ კომპიუტერში.

English terms: online code editor, live preview, sandbox, SQL query, frontend practice.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'programming-web'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'TUTORIAL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'CDC Code და SQL სტუდია: სად ვივარჯიშოთ', 'https://developer.mozilla.org/en-US/docs/Learn_web_development', 'developer.mozilla.org'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'web-programming/05-cdc-code-sql-studio.md');
