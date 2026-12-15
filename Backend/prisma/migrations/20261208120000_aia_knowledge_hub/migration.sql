-- Aia knowledge hub (admin -> AIA -> knowledge centre): DATA ONLY, no schema change, no new table.
-- Tools, links and media that Aia knows about are ordinary rows of cdc_knowledge_documents in three reserved folders
-- (services/knowledgeBase/hubEntries.ts). This migration creates those folders and writes the platform's own
-- workspaces once (services/knowledgeBase/hubDefaults.ts, rendered with renderHubContent). Idempotent: an existing
-- folder or entry is left as it is, so an admin's later edit or delete is never undone.

INSERT INTO "knowledge_folders" ("id", "slug", "nameKa", "nameEn", "description", "sortOrder", "updatedAt") VALUES
  ('7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5a01', 'aia-tools', 'აიას ინსტრუმენტები', 'Aia tools', 'პლატფორმის სამუშაო სივრცეები, რომლებსაც აია სტუდენტს სთავაზობს.', 910, CURRENT_TIMESTAMP),
  ('7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5a02', 'aia-links', 'აიას ბმულები', 'Aia links', 'სასწავლო და სამუშაო ბმულები.', 911, CURRENT_TIMESTAMP),
  ('7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5a03', 'aia-media', 'აიას მედია (ვიდეო და ფოტო)', 'Aia media (videos and photos)', 'აიასთვის მიბმული ვიდეოები და ფოტოები.', 912, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl")
SELECT '7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5b01', 'aia-hub/tools/design-studio', 0, 1, 'CDC დიზაინ-სტუდია (Photo + Vector, აიას გზამკვლევით)
Type: CDC platform tool (workspace)
Address: /dashboard/tools/design-studio?mode=vector&tour=1
Fits courses and topics: გრაფიკული დიზაინი, ფოტოშოპი, Photoshop, ილუსტრატორი, Illustrator, ლოგო, ლოგოს დიზაინი, ვექტორული გრაფიკა, ფოტოს რეტუში, ბანერი, პოსტერი, graphic design, logo design, vector graphics, photo editing
About: ბრაუზერში მომუშავე პროფესიონალური დიზაინის სამუშაო სივრცე: სტუდენტს გარე პროგრამის ჩამოწერა არ სჭირდება. Photo რეჟიმი (/dashboard/tools/design-studio?mode=photo) Photoshop-ის მსგავსია: ფენები, ფუნჯი, კალამი, ლასო, ტექსტი, ფილტრები, PNG ექსპორტი. Vector რეჟიმი (/dashboard/tools/design-studio?mode=vector) Illustrator-ის მსგავსია: კალამი და მრუდები, ფიგურები, ტექსტი, ფერები, ფენები, SVG ექსპორტი. მისამართზე ?tour=1 რთავს აიას ნაბიჯ-ნაბიჯ გზამკვლევს: ანიმირებული ხელი აჩვენებს, რომელ ინსტრუმენტს ან ტილოს დააწკაპოს. პირადი კურსის დიზაინის გაკვეთილზე ღილაკი „გახსენი სამუშაო სივრცეში (აიას გზამკვლევით)“ სტუდიას სწორ რეჟიმში ხსნის და გაკვეთილის დავალებას აჩვენებს. A browser-based Photoshop / Illustrator style workspace with photo and vector modes and a step-by-step guide.
When a learner''s course, lesson or task is about these topics, suggest working in this tool at /dashboard/tools/design-studio?mode=vector&tour=1 instead of installing an external program.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'aia-tools'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'AI_TOOL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'CDC დიზაინ-სტუდია (Photo + Vector, აიას გზამკვლევით)', '/dashboard/tools/design-studio?mode=vector&tour=1'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'aia-hub/tools/design-studio');

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl")
SELECT '7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5b02', 'aia-hub/tools/lego-qr-generator', 0, 1, 'LEGO QR გენერატორი
Type: CDC platform tool (workspace)
Address: /tools/qr-generator
Fits courses and topics: QR კოდი, ბმულის გაზიარება, LEGO, მარკეტინგი, QR code
About: შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის და გადმოწერე PNG ან SVG ფორმატში. უფასოა ანგარიშში შესულებისთვის. Create a LEGO style QR code for any link.
When a learner''s course, lesson or task is about these topics, suggest working in this tool at /tools/qr-generator instead of installing an external program.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'aia-tools'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'AI_TOOL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'LEGO QR გენერატორი', '/tools/qr-generator'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'aia-hub/tools/lego-qr-generator');

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl")
SELECT '7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5b03', 'aia-hub/tools/audio-studio', 0, 1, 'აუდიო და კარაოკე სტუდია
Type: CDC platform tool (workspace)
Address: /dashboard/tools/audio-studio
Fits courses and topics: აუდიო მონტაჟი, ხმის დამუშავება, პოდკასტი, მუსიკა, კარაოკე, audio editing, podcast, music
About: გაჭერით, შეცვალეთ ტონალობა და სიჩქარე, დაამუშავეთ ხმა და გადმოწერეთ, პირდაპირ ბრაუზერში. Cut, change the key and speed, shape the sound and export in the browser.
When a learner''s course, lesson or task is about these topics, suggest working in this tool at /dashboard/tools/audio-studio instead of installing an external program.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'aia-tools'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'AI_TOOL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'აუდიო და კარაოკე სტუდია', '/dashboard/tools/audio-studio'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'aia-hub/tools/audio-studio');

INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl")
SELECT '7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5b04', 'aia-hub/tools/code-studio', 0, 1, 'Code და SQL სტუდია
Type: CDC platform tool (workspace)
Address: /dashboard/tools/code-studio
Fits courses and topics: პროგრამირება, კოდი, SQL, მონაცემთა ბაზები, JavaScript, Python, programming, databases
About: ბრაუზერში მომუშავე კოდისა და SQL-ის სასწავლო სიმულატორი: სტუდენტი წერს და უშვებს კოდს ან SQL მოთხოვნებს ინსტალაციის გარეშე. A code and SQL practice workspace in the browser.
When a learner''s course, lesson or task is about these topics, suggest working in this tool at /dashboard/tools/code-studio instead of installing an external program.', CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'aia-tools'), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'AI_TOOL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", 'Code და SQL სტუდია', '/dashboard/tools/code-studio'
WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = 'aia-hub/tools/code-studio');
