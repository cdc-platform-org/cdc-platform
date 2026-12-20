/**
 * Knowledge base - the default entries of Aia's knowledge hub (the platform's own workspaces).
 * Exports: HUB_DEFAULT_ENTRIES.
 *
 * They are written ONCE by the migration 20261208120000_aia_knowledge_hub (rendered with hubEntries.renderHubContent;
 * __tests__/hubEntries.test.ts checks that the migration text still equals this list). After that they are ordinary
 * hub rows: an admin can edit, switch off or delete them, and nothing writes them again.
 */
import type { HubCategory, HubEntryInput } from './hubEntries';

export const HUB_DEFAULT_ENTRIES: Array<{ id: string; category: HubCategory; input: HubEntryInput }> = [
  {
    id: 'aia-hub/tools/design-studio',
    category: 'tools',
    input: {
      title: 'CDC დიზაინ-სტუდია (Photo + Vector, აიას გზამკვლევით)',
      url: '/dashboard/tools/design-studio?mode=vector&tour=1',
      topics: 'გრაფიკული დიზაინი, ფოტოშოპი, Photoshop, ილუსტრატორი, Illustrator, ლოგო, ლოგოს დიზაინი, ვექტორული გრაფიკა, ფოტოს რეტუში, ბანერი, პოსტერი, graphic design, logo design, vector graphics, photo editing',
      description:
        'ბრაუზერში მომუშავე პროფესიონალური დიზაინის სამუშაო სივრცე: სტუდენტს გარე პროგრამის ჩამოწერა არ სჭირდება. ' +
        'Photo რეჟიმი (/dashboard/tools/design-studio?mode=photo) Photoshop-ის მსგავსია: ფენები, ფუნჯი, კალამი, ლასო, ტექსტი, ფილტრები, PNG ექსპორტი. ' +
        'Vector რეჟიმი (/dashboard/tools/design-studio?mode=vector) Illustrator-ის მსგავსია: კალამი და მრუდები, ფიგურები, ტექსტი, ფერები, ფენები, SVG ექსპორტი. ' +
        'მისამართზე ?tour=1 რთავს აიას ნაბიჯ-ნაბიჯ გზამკვლევს: ანიმირებული ხელი აჩვენებს, რომელ ინსტრუმენტს ან ტილოს დააწკაპოს. ' +
        'პირადი კურსის დიზაინის გაკვეთილზე ღილაკი „გახსენი სამუშაო სივრცეში (აიას გზამკვლევით)“ სტუდიას სწორ რეჟიმში ხსნის და გაკვეთილის დავალებას აჩვენებს. ' +
        'A browser-based Photoshop / Illustrator style workspace with photo and vector modes and a step-by-step guide.',
    },
  },
  {
    id: 'aia-hub/tools/lego-qr-generator',
    category: 'tools',
    input: {
      title: 'LEGO QR გენერატორი',
      url: '/tools/qr-generator',
      topics: 'QR კოდი, ბმულის გაზიარება, LEGO, მარკეტინგი, QR code',
      description: 'შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის ან ფაილისთვის და გადმოწერე PNG ან SVG ფორმატში. ბმულის QR კოდები ყველა რეგისტრირებული მომხმარებლისთვის უფასოა (უფასო კოდს კუთხეში პატარა cdc.org.ge წარწერა აქვს); ფოტოს, დოკუმენტის, ვიდეოსა და PDF-ის კოდები — 29 ₾ / თვე ან 249 ₾ / წელი. აქციით 2027 წლის 31 მარტამდე ყველა კოდი უფასოა. Create a LEGO style QR code for any link or file: link QR codes are free for every registered user (a free code carries a small cdc.org.ge corner label); photo, document, video and PDF codes cost 29 GEL / month or 249 GEL / year. Every code is free until 31 March 2027 (launch promo).',
    },
  },
  {
    id: 'aia-hub/tools/audio-studio',
    category: 'tools',
    input: {
      title: 'აუდიო და კარაოკე სტუდია',
      url: '/dashboard/tools/audio-studio',
      topics: 'აუდიო მონტაჟი, ხმის დამუშავება, პოდკასტი, მუსიკა, კარაოკე, audio editing, podcast, music',
      description: 'გაჭერით, შეცვალეთ ტონალობა და სიჩქარე, დაამუშავეთ ხმა და გადმოწერეთ, პირდაპირ ბრაუზერში. Cut, change the key and speed, shape the sound and export in the browser.',
    },
  },
  {
    id: 'aia-hub/tools/code-studio',
    category: 'tools',
    input: {
      title: 'Code და SQL სტუდია',
      url: '/dashboard/tools/code-studio',
      topics: 'პროგრამირება, კოდი, SQL, მონაცემთა ბაზები, JavaScript, Python, programming, databases',
      description: 'ბრაუზერში მომუშავე კოდისა და SQL-ის სასწავლო სიმულატორი: სტუდენტი წერს და უშვებს კოდს ან SQL მოთხოვნებს ინსტალაციის გარეშე. A code and SQL practice workspace in the browser.',
    },
  },
];
