// KA strings — admin page "Office Tutor" (pages/admin/office-tutor.tsx + src/components/admin/officeTutor/):
// the Excel / Word / PowerPoint browser extension — switch and limits, knowledge base, questions, curated answers.
export const KA_OFFICE_TUTOR: Record<string, string> = {
  "Office Tutor": "Office Tutor",
  "Browser extension that teaches Excel, Word and PowerPoint on the web: lessons with a pointing hand, practice checks and a help chat.":
    "ბრაუზერის გაფართოება, რომელიც ასწავლის Excel-ს, Word-სა და PowerPoint-ს ვებში: გაკვეთილები მაჩვენებელი ხელით, პრაქტიკის შემოწმება და დახმარების ჩატი.",
  "Could not load the Office Tutor status.": "Office Tutor-ის სტატუსის ჩატვირთვა ვერ მოხერხდა.",

  // status card
  "Help chat": "დახმარების ჩატი",
  "Answers only when the server switch AND this switch are both on.": "პასუხობს მხოლოდ მაშინ, როცა სერვერის გადამრთველიც და ეს გადამრთველიც ჩართულია.",
  "On": "ჩართულია",
  "Off": "გამორთულია",
  "Turn the help chat on? Signed-in extension users will get AI answers (paid Azure calls, within the daily limits).":
    "ჩავრთოთ დახმარების ჩატი? გაფართოების ავტორიზებული მომხმარებლები მიიღებენ AI პასუხებს (ფასიანი Azure გამოძახებები, დღიური ლიმიტების ფარგლებში).",
  "Server switch OFFICE_TUTOR_CHAT_ENABLED is on.": "სერვერის გადამრთველი OFFICE_TUTOR_CHAT_ENABLED ჩართულია.",
  "Server switch OFFICE_TUTOR_CHAT_ENABLED is off — the chat stays closed whatever this page says.":
    "სერვერის გადამრთველი OFFICE_TUTOR_CHAT_ENABLED გამორთულია — ჩატი დახურული რჩება, რაც არ უნდა იყოს მითითებული ამ გვერდზე.",
  "Live: learners get answers.": "აქტიურია: მოსწავლეები პასუხებს იღებენ.",
  "Not live: the extension uses its built-in offline answers.": "არ არის აქტიური: გაფართოება იყენებს ჩაშენებულ ოფლაინ პასუხებს.",
  "Free AI answers per learner per day": "უფასო AI პასუხები ერთ მოსწავლეზე დღეში",
  "Model for Georgian answers": "მოდელი ქართული პასუხებისთვის",
  "Main (better Georgian)": "ძირითადი (უკეთესი ქართული)",
  "Mini (cheaper)": "Mini (უფრო იაფი)",
  "Main-model answers per day (all users)": "ძირითადი მოდელის პასუხები დღეში (ყველა მომხმარებელზე)",
  "Models: mini = {0}, main = {1}. Hard formula questions and Georgian answers use main until the daily cap, then mini.":
    "მოდელები: mini = {0}, ძირითადი = {1}. რთულ ფორმულებზე კითხვებსა და ქართულ პასუხებს ძირითადი მოდელი სცემს დღიური ლიმიტის ამოწურვამდე, შემდეგ კი mini.",
  "Last change: {0}, {1}.": "ბოლო ცვლილება: {0}, {1}.",
  "Saving failed.": "შენახვა ვერ მოხერხდა.",

  // knowledge base
  "Knowledge base": "ცოდნის ბაზა",
  "Official Microsoft documentation under the CC BY 4.0 licence: one page per Excel function. Answers cite these pages. Refreshed monthly; unchanged pages are skipped.":
    "Microsoft-ის ოფიციალური დოკუმენტაცია CC BY 4.0 ლიცენზიით: თითო გვერდი Excel-ის თითოეულ ფუნქციაზე. პასუხები ამ გვერდებს უთითებს წყაროდ. ახლდება თვეში ერთხელ; უცვლელი გვერდები გამოტოვებულია.",
  "Update now": "განახლება ახლავე",
  "Updating…": "ახლდება…",
  "Update started. It takes a minute or two; this card refreshes by itself.": "განახლება დაიწყო. ერთ-ორ წუთს გასტანს; ეს ბარათი თავად განახლდება.",
  "An update is already running.": "განახლება უკვე მიმდინარეობს.",
  "Please wait before the next update.": "გთხოვთ, მოიცადოთ შემდეგ განახლებამდე.",
  "Could not start the update.": "განახლების დაწყება ვერ მოხერხდა.",
  "Pages": "გვერდები",
  "Chunks": "ფრაგმენტები",
  "With vectors": "ვექტორებით",
  "Last update": "ბოლო განახლება",
  "No embedding deployment is set (AZURE_OPENAI_EMBEDDING_DEPLOYMENT): search uses keywords only. It still works; vectors make it smarter.":
    "embedding-ის deployment არ არის მითითებული (AZURE_OPENAI_EMBEDDING_DEPLOYMENT): ძიება მხოლოდ საკვანძო სიტყვებით ხდება. ასეც მუშაობს; ვექტორები მას უფრო ჭკვიანს გახდის.",
  "Last run ({0}): {1} — {2} pages seen, {3} changed, {4} vectors.": "ბოლო გაშვება ({0}): {1} — ნანახია {2} გვერდი, შეიცვალა {3}, ვექტორი {4}.",
  "Hide sources": "წყაროების დამალვა",
  "Show sources ({0})": "წყაროების ჩვენება ({0})",
  "{0} chunks": "{0} ფრაგმენტი",

  // questions + curated answers
  "Questions": "კითხვები",
  "Needs attention": "ყურადღებას საჭიროებს",
  "Unanswered": "უპასუხო",
  "Thumbs down": "უარყოფითი შეფასება",
  "Thumbs up": "დადებითი შეფასება",
  "All apps": "ყველა აპლიკაცია",
  "App": "აპლიკაცია",
  "Other": "სხვა",
  "Curated": "დამტკიცებული",
  "Cache": "ქეში",
  "AI": "AI",
  "Not answered": "პასუხი არ გაცემულა",
  "In progress": "მიმდინარეობს",
  "AI error": "AI-ის შეცდომა",
  "Errors": "შეცდომები",
  "Could not load the questions.": "კითხვების ჩატვირთვა ვერ მოხერხდა.",
  "No questions here yet.": "აქ ჯერ კითხვები არ არის.",
  "Make curated answer": "დამტკიცებული პასუხის შექმნა",
  "Page {0} of {1}": "გვერდი {0} / {1}",
  "Curated answers ({0})": "დამტკიცებული პასუხები ({0})",
  "Served before any AI call when a question is close enough. Free, and worded the way you want.":
    "საკმარისად მსგავს კითხვაზე ეს პასუხი გაიცემა ყოველგვარი AI გამოძახების გარეშე. უფასოა და ზუსტად თქვენი ფორმულირებით.",
  "{0} Show me steps": "„მაჩვენე“ — {0} ნაბიჯი",
  "Delete this curated answer?": "წავშალოთ ეს დამტკიცებული პასუხი?",
  "New curated answer": "ახალი დამტკიცებული პასუხი",
  "Edit curated answer": "დამტკიცებული პასუხის რედაქტირება",
  "Any app": "ნებისმიერი აპლიკაცია",
  "Question (as learners ask it)": "კითხვა (ისე, როგორც მოსწავლეები სვამენ)",
  "Answer (Georgian)": "პასუხი (ქართულად)",
  "Answer (English)": "პასუხი (ინგლისურად)",
  "\"Show me\" steps (optional)": "„მაჩვენე“ ნაბიჯები (არასავალდებულო)",
  "Add step": "ნაბიჯის დამატება",
  "Button label = the exact English name the button has on screen (its tooltip), e.g. AutoSum, Bold, Sort & Filter.":
    "ღილაკის სახელი = ზუსტი ინგლისური სახელი, რომელიც ღილაკს ეკრანზე აქვს (მინიშნებაში), მაგ. AutoSum, Bold, Sort & Filter.",
  "Button label (English)": "ღილაკის სახელი (ინგლისურად)",
  "Shortcut (optional)": "კლავიშების კომბინაცია (არასავალდებულო)",
  "What to do (Georgian)": "რა უნდა გააკეთოს (ქართულად)",
  "What to do (English)": "რა უნდა გააკეთოს (ინგლისურად)",
  "Each step needs the button label and the text in both languages.": "თითოეულ ნაბიჯს სჭირდება ღილაკის სახელი და ტექსტი ორივე ენაზე.",
  "Approved (served to learners)": "დამტკიცებულია (ეჩვენება მოსწავლეებს)",

  // lessons + usage
  "Lessons ({0})": "გაკვეთილები ({0})",
  "Lessons ship inside the extension; the chat links to them. Read-only here.": "გაკვეთილები გაფართოებაშივეა ჩაშენებული; ჩატი მათზე მიუთითებს. აქ მხოლოდ სანახავად.",
  "{0} steps": "{0} ნაბიჯი",
  "Usage and estimated cost": "გამოყენება და სავარაუდო ხარჯი",
  "Last {0} days: about {1} GEL. Estimate from token counts and list prices; the Azure invoice is the real number.":
    "ბოლო {0} დღე: დაახლოებით {1} ლარი. შეფასება ტოკენების რაოდენობისა და საპრაისო ფასების მიხედვით; რეალური თანხა Azure-ის ინვოისშია.",
  "No questions yet.": "კითხვები ჯერ არ ყოფილა.",
  "AI answers": "AI პასუხები",
  "Limit reached": "ლიმიტი ამოწურულია",
  "Cost (GEL)": "ხარჯი (ლარი)",
};
