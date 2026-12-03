/**
 * "AI Business English for Startups" - the study notes that fill the platform knowledge base (RAG) for this course.
 * Exports: KnowledgeNote, KNOWLEDGE_NOTES, noteFilename.
 *
 * Every note is ORIGINAL text written for CDC, in our own words - not a copy and not a translation of any publisher's page. Each one names the
 * official page it is related to (YC, Techstars, Stripe, Google AI, Cambridge English) so a learner can read the original; that link is also
 * stored as the document's sourceUrl and is checked by the importer (a link that does not answer is never marked verified). A note with no
 * external source says so. Numbers inside examples are INVENTED practice data and are marked as such - they are never presented as facts.
 * What was actually read on the official pages before writing (2026-11-29): Techstars "Master Your Pitch" (five-minute structure), YC "Guide to
 * Demo Day Pitches" (story first, slides support it, a video is rarely a good idea), Stripe Atlas "Fundraise with SAFEs" (post-money SAFE
 * templates drafted by YC, valuation cap or discount), Google "Prompting strategies" (clear instructions, constraints, examples), Cambridge
 * "Business qualifications" (the BEC exams are discontinued outside China). The YC Startup Library pages and the British Council pages could not
 * be read by the importer's machine, so those notes stay at the level of topic and general practice.
 * Visibility: these notes are PUBLIC knowledge (the homepage assistant and Aia may quote them), so they are general study notes, never the paid lessons.
 */
export interface KnowledgeNote {
  slug: string;
  module: 1 | 2 | 3 | 4 | 5;
  title: string;
  /** The official page the note is related to (null = general professional practice, no external source). */
  sourceUrl: string | null;
  sourceLabel: string | null;
  body: string;
}

export const noteFilename = (note: Pick<KnowledgeNote, 'slug'>): string => `ai-business-english/${note.slug}.md`;

const HEADER = 'Original CDC study notes, written in our own words (not a copy of any publisher page).';
const related = (label: string | null, url: string | null): string => (label && url ? `Related official reading: ${label} - ${url}` : 'Basis: general professional practice (no external source).');

const note = (slug: string, module: KnowledgeNote['module'], title: string, source: [string, string] | null, body: string): KnowledgeNote => ({
  slug,
  module,
  title,
  sourceUrl: source ? source[1] : null,
  sourceLabel: source ? source[0] : null,
  body: `# ${title}\n\n${HEADER}\n${related(source ? source[0] : null, source ? source[1] : null)}\n\n${body.trim()}\n`,
});

export const KNOWLEDGE_NOTES: readonly KnowledgeNote[] = [
  // ---- Module 1: Startup Pitching in English -------------------------------------------------------------------------------
  note('m1-hook-and-one-sentence', 1, 'Startup pitch in English: the hook and the one-sentence description', ['Y Combinator Startup Library - How to Pitch Your Startup', 'https://www.ycombinator.com/library/6q-how-to-pitch-your-startup'], `
## Why the first sentences decide everything
A listener decides very early whether to keep listening. Your first job is to be understood, not to sound impressive. Plain words beat buzzwords.

## The one-sentence description
Pattern: "We help [specific customer] [get a result] by [how]."
- Weak: "We are a next-generation AI-powered platform that disrupts the learning ecosystem."
- Better: "We help freelancers pass English job interviews by practising with an AI interviewer."
Test: say it to a friend outside your industry. If they can repeat it in their own words, it works.

## Three kinds of hook (the first 15 seconds)
1. A concrete fact: "Every month thousands of freelancers lose a client over one badly written email." (use only a figure you can source)
2. A short customer story: "Last week a designer lost a contract because of a single email."
3. A question the listener answers in their head: "When did you last send an email you were afraid to send?"

## Phrases to use
- "In one sentence: we help ..."
- "The problem we solve is ..."
- "Here is what that looks like for a real customer."
- "Let me start with a story."

## Common mistakes
Starting with your name and company history; listing five features; using jargon such as "synergy", "ecosystem" or "disruptive"; reading from the slide.
Example numbers in these notes are invented for practice.
`),

  note('m1-problem-solution-market', 1, 'Problem, solution and market size (TAM, SAM, SOM) in plain English', ['Y Combinator Startup Library - How to Pitch Your Company', 'https://www.ycombinator.com/library/4b-how-to-pitch-your-company'], `
## Problem and solution
- Name ONE specific customer and ONE painful, frequent problem. "Small online shops lose orders because replies take two days."
- Show evidence that the problem is real: customer quotes, what they do today instead, what it costs them.
- The solution answers the problem directly. A list of features is not a solution.
Phrases: "Our customers are ...", "Today they solve it by ...", "That costs them ...", "We fix it by ...", "Why now? Because ..."

## TAM, SAM, SOM
- TAM (total addressable market): everyone who could buy, if you served the whole world.
- SAM (serviceable addressable market): the part you can really reach with your product, language and sales channel.
- SOM (serviceable obtainable market): the share you can realistically win in the next few years.
Prefer a bottom-up estimate: number of customers x price per customer. Invented example: "2,000 agencies x 20 seats x 15 dollars a month x 12 months = a SAM of 7.2 million dollars a year."
Weak: "If we get just 1 percent of a huge market ..." Strong: "We assume ... conservatively ... our source is ..."

## Phrases for the market slide
- "We estimate the market at ... based on ..."
- "Our starting segment is ..., because ..."
- "The assumption behind this number is ..."
`),

  note('m1-traction-deck-timing', 1, 'Traction, the deck and a five-minute pitch', ['Techstars Entrepreneur Toolkit - Master Your Pitch', 'https://toolkit.techstars.com/master-your-pitch'], `
## A five-minute pitch has a shape
The Techstars toolkit splits a five-minute pitch roughly like this: an introduction of about one minute, a demo of about two to three minutes, the business part of about one to one and a half minutes, and a closing of about half a minute. Use it as a planning frame and rehearse with a timer.

## Story first, slides second
Y Combinator's Demo Day guide makes the same point from the stage: the story is the main thing and the slides only support it. Build the story first, then the slides. If you have impressive traction, lead with it. Videos and complicated charts usually distract - investors want to watch you present live.

## Traction vocabulary
- MRR / ARR: monthly / annual recurring revenue. "We reached ... MRR in ... months."
- active users, retention, churn, conversion, waitlist, pilot, letter of intent (LOI).
- growth phrases: "grew from ... to ... in ...", "month-over-month", "week-on-week".
- vanity metrics (downloads, page views) are weak unless tied to revenue or retention.

## Business model in one minute
Say who pays, how much, how often, and what one customer costs you to win (CAC) versus what they bring over time (LTV). "Customers pay ... a month; it costs us ... to win one; they stay ... months on average." (Fill in your own real numbers.)

## The ask
"We are raising [amount] to reach [milestones] in [period]." Ask for milestones, not for a list of expenses.
`),

  // ---- Module 2: Investor & Partner Communication --------------------------------------------------------------------------
  note('m2-cold-email-investors', 2, 'Cold emails to investors and partners: structure and phrases', ['Y Combinator Startup Library - How to cold email investors', 'https://www.ycombinator.com/library/65-how-to-cold-email-investors'], `
## What a good cold email does
It is short enough to read in about a minute, states plain facts first, and asks for one small next step. It comes from an address that shows your name.

## Structure
1. Subject line: clear and specific. "Seed round - AI English practice for freelancers - 3,000 users" (invented numbers).
2. One sentence: what the company does.
3. The problem and the customer, in one or two sentences.
4. Proof: traction, pilots, revenue - facts only.
5. Market in one line, and who is on the team.
6. The ask: one clear request. "Would you be open to a 20-minute call next week?"
7. A link to a short deck or demo (do not attach heavy files).

## Phrases
- "I'm the founder of ..., we help ... do ..."
- "Since launching in ..., we have ..."
- "I thought of you because you invested in ..."
- "If this isn't a fit, I'd still value your view on ..."
- "Thank you for your time."

## Avoid
Long origin stories, buzzwords, a vague ask ("let me know your thoughts"), and sending the same email again after a day.
`),

  note('m2-follow-up-discovery', 2, 'Follow-ups and discovery calls with investors and partners', ['Techstars - How to Approach Investors', 'https://www.techstars.com/blog/founder-advice/how-to-approach-investors'], `
## Targeting beats volume
Research each investor or partner before writing: what they back, what they wrote, who can introduce you. A warm introduction from someone they trust is usually stronger than a cold message.

## Follow-ups
Wait a reasonable time (a week is a common rule of thumb), add something new, keep it short.
- "Following up on my note from last week - since then we have ..."
- "I wanted to share a quick update: ..."
- "Is there someone else on your team I should speak to?"
- Closing a loop politely: "I understand the timing isn't right. May I keep you updated?"

## Running a discovery call
Open: "Thank you for taking the time. Would you prefer a short presentation, or a conversation?"
Questions to understand them: "What do you look for at this stage?", "What would make this a clear yes for you?", "What concerns do you have so far?"
Close: "What would be the best next step?" and "Based on what you've heard, what worries you most about this company?" - then listen.

## After the call
Send a recap within a day: thanks, two or three points you agreed, what you will send and by when.
`),

  note('m2-term-sheet-safe-vocabulary', 2, 'Term sheet, SAFE and negotiation vocabulary for founders', ['Stripe Atlas - Fundraise with SAFEs', 'https://docs.stripe.com/atlas/fundraise-with-safes'], `
These notes explain words, not law. Contracts differ by country and deal: have a lawyer with venture experience read anything you sign.

## Core terms
- SAFE (simple agreement for future equity): money now, shares later, at the next priced round. Stripe's fundraising tool uses post-money SAFE templates drafted by Y Combinator, with either a valuation cap or a discount.
- Valuation cap: the maximum company value used to convert the SAFE into shares. Discount: the percentage off the price that new investors pay.
- Term sheet: a summary of the proposed deal - valuation, amount, ownership, investor rights. Mostly non-binding, but it frames the final documents.
- Cap table: who owns what. Dilution: your share shrinks when new shares are issued.
- Pro rata: the right to invest in later rounds to keep one's percentage. Liquidation preference: who is paid first if the company is sold.
- Vesting and cliff: founders earn their shares over time; nothing vests before the cliff date.
- Lead investor, due diligence, closing.

## Negotiation phrases
- "Could you walk us through how the cap was calculated?"
- "We'd like to understand the liquidation preference in more detail."
- "That's higher than we expected. Could we discuss the valuation?"
- "We can agree to ... if the ... can be adjusted."
- "Let us review this with our lawyer and come back to you by Friday."
`),

  // ---- Module 3: Global B2B Sales & Negotiations ---------------------------------------------------------------------------
  note('m3-value-proposition', 3, 'Value proposition for B2B customers (and how it differs from an investor pitch)', ['Y Combinator Startup Library - How pitching investors is different than pitching customers', 'https://www.ycombinator.com/library/7u-how-pitching-investors-is-different-than-pitching-customers'], `
## Customers buy a result, investors buy growth
A customer wants to know: will this solve my problem soon, and what does it cost? An investor wants to know how large the company can become. Change your language when you change the listener.

## A value proposition in one breath
"For [customer type] who [has this need], [product] is a [category] that [main benefit]. Unlike [alternative], we [difference]."
Example (invented): "For small logistics teams who lose hours on customs emails, ShipNote drafts them in correct English in a minute. Unlike templates, it adapts to each case."

## Talk in outcomes and proof
- time saved, cost reduced, risk lowered, revenue gained - with a customer example.
- "Teams like yours typically ..." only if you can back it with data.
- Discovery questions: "How do you handle this today?", "What does that cost you?", "Who else is involved in the decision?"

## Phrases
- "What we hear from customers is ..."
- "In practical terms, that means ..."
- "Would it help if I showed you with your own example?"
`),

  note('m3-objection-handling', 3, 'Handling objections in English: price, timing, security, competitors', null, `
## A simple frame: Acknowledge - Clarify - Respond - Confirm
1. Acknowledge: "That's a fair concern."
2. Clarify: "Just so I understand, is it the total price or the monthly cost?"
3. Respond with a fact, an example or an option.
4. Confirm: "Does that address your concern?"

## Typical objections and replies
- Price: "I understand budget matters. Let me show you what it replaces today, and we can look at a smaller starting package."
- Timing: "Understood. What would need to be in place for this to become a priority? We could start with a small pilot."
- Security: "Good question. We can share our security overview, and your team can ask us anything directly."
- Competitor: "They're a solid option. Where we differ is ... Would you like a side-by-side on the points that matter to you?"
- Need to ask someone: "Of course. Would it help if I joined a short call with them to answer questions?"

## Tone
Stay calm and curious. Never argue; ask a question. Do not promise what you cannot deliver, and do not criticise a competitor.
`),

  note('m3-closing-negotiation', 3, 'Closing and negotiating a B2B deal: next steps and concessions', null, `
## Closing language
- A trial close: "Based on what we've covered, does this look like a fit?"
- Summarise: "So you need ..., you'd like to start with ..., and the decision is with ... by ..."
- Next step with a date: "Shall we schedule the kickoff for next Tuesday?"
- Written recap: "To confirm what we agreed: ..."

## Negotiating
- Know your walk-away point before the meeting. Prepare what you can offer and what you cannot.
- Trade, don't give: "If you can commit to a 12-month term, we can offer ..." (if ... then ...).
- Ask before conceding: "What matters most to you in this agreement?"
- Handle a hard "no" politely: "I understand. Can we agree on what would make it work?"
- Silence is fine. After you state a price or a condition, wait.

## Useful phrases
"We'd be happy to ...", "Would you be open to ...?", "That's outside what we can do at this price, but we could ...", "Let me take that back to my team and confirm by Thursday."
`),

  // ---- Module 4: AI Tools for Daily Business English ----------------------------------------------------------------------
  note('m4-prompting-business-emails', 4, 'Prompting an AI assistant to write business emails', ['Google AI for Developers - Prompting strategies', 'https://ai.google.dev/gemini-api/docs/prompting-strategies'], `
## Good prompts are clear, specific and bounded
The official prompting guides agree on the basics: give clear and specific instructions, state constraints, and show an example of what you want.

## A reliable structure
Role - Context - Task - Constraints - Format - Tone.
Example prompt: "You are an experienced startup advisor. I am a founder in Georgia writing to a seed investor I met at an event. Write a follow-up email of at most 120 words in clear, friendly, professional English. Include one sentence of traction: [your real fact]. End with one clear request for a 20-minute call. Give me two versions."

## Iterate
Ask for changes in small steps: "Make it shorter", "More direct", "Replace the third sentence", "Explain your changes in one line each."
Give an example of your own good email and say "match this style" (the guides call this few-shot prompting).

## Check before you send
- Facts and numbers: the AI can invent them. Only keep what you can prove.
- Names, titles and dates.
- Tone: does it sound like you? Remove stock phrases.
- Confidentiality: never paste secrets, contracts or personal data you should not share.
`),

  note('m4-prompting-presentations-meetings', 4, 'Using AI for presentations and meeting summaries', ['Google AI for Developers - Prompting strategies', 'https://ai.google.dev/gemini-api/docs/prompting-strategies'], `
## Presentations
- Outline: "Create a 6-slide outline for a 3-minute seed pitch for [one-sentence description]. For each slide give a headline of at most 6 words and the single message."
- Speaker notes: "Write spoken notes for slide 3, in simple English, 40 seconds, no jargon."
- Simplify: "Rewrite this paragraph for a listener who is not an expert. Keep every number unchanged."

## Meeting summaries
Paste your own notes or a transcript you are allowed to share, then ask: "Summarise in three parts: decisions, action items with owner and date, open questions. Keep it under 150 words."
Always read the result against the notes: AI can attribute a decision to the wrong person.

## Good habits
- Say who the audience is and how much time you have.
- Ask for a table or a bullet list when you need structure.
- Keep the numbers yourself: tell the AI "do not change or add any figure."
- You are responsible for what you present, whoever wrote the first draft.
`),

  note('m4-ai-roleplay-and-feedback', 4, 'AI role-play: practise with a simulated investor or client and get your English corrected', ['Google AI for Developers - Prompting strategies', 'https://ai.google.dev/gemini-api/docs/prompting-strategies'], `
## Set up the scene
"Act as a sceptical seed investor. I will pitch my startup: [one sentence]. Ask me one question at a time. Stay in character. After each answer give me: (1) one thing I did well, (2) one correction of my English with a better version, (3) the next question."

## Variations
- B2B buyer: "Act as a procurement manager at a mid-sized company. You are interested but worried about price and security."
- Time pressure: "You have only five minutes. Interrupt me if I am vague."
- Level: "Use B2 vocabulary" or "challenge me at C1 level".

## Getting useful feedback
Ask for specific, small corrections: grammar, word choice, a more natural phrase, a shorter sentence. Ask "Why is this better?" so you learn the rule, then say the improved sentence aloud.

## Limits
The AI does not know your real numbers or the real investor; it can be too polite or invent details. Use it to rehearse language and structure, not as a source of facts. Do not share confidential information.
`),

  // ---- Module 5: Demo Day & Live Q&A --------------------------------------------------------------------------------------
  note('m5-storytelling-on-stage', 5, 'Storytelling on stage: a short pitch people remember', ['Y Combinator - A Guide to Demo Day Presentations', 'https://www.ycombinator.com/blog/guide-to-demo-day-pitches/'], `
## One story, one message
Pick the few things you most want remembered - an audience keeps only one or two. Build the story first and let the slides support it, not the other way round.

## A simple arc
Character (your customer) - Problem (what goes wrong) - Turning point (the insight or the product) - Result (proof) - Invitation (what you ask).
Open with your strongest point. If you have real traction, do not bury it.

## On stage
- Speak slowly; pause after the key number or sentence.
- Look at people, not at the screen.
- Simple slides: a few words, one idea each. Avoid complicated charts, gimmicks and videos - the audience wants to see you present.
- Practise out loud with a timer; cut anything that does not serve the message.

## Phrases for transitions
"Here is what happened next ...", "That's why we built ...", "The result: ...", "So what are we asking for today? ..."
`),

  note('m5-tough-investor-questions', 5, 'Answering tough investor questions with confidence', ['Y Combinator Startup Library - A guide to seed fundraising', 'https://www.ycombinator.com/library/4A-a-guide-to-seed-fundraising'], `
## A calm structure: Bridge - Answer - Evidence - Close
"That's a fair question. [Answer in one sentence.] [One fact or example.] Does that address it?"

## Questions you will hear
Why now? Who are your competitors and why will you win? What is your moat? How do you get customers and what does it cost? Why are you the team to do this? What will you do with the money? What is the biggest risk? What if a large company copies you?

## Model answers (shape, not content)
- Competitors: "Customers use X or a spreadsheet today. We win because ..., and we can show it with ..."
- Biggest risk: name a real one and your plan: "Our biggest risk is ... We are reducing it by ..."
- You don't know: "I don't have that number in front of me. My estimate is ..., and I'll send you the exact figure today."
- A hostile question: stay calm, do not defend; restate the concern and answer the fair part.

## Habits
Keep answers under about 30 seconds, stay honest about stage and limits, never guess a figure as if it were fact, and end by checking: "Would you like more detail on that?"
`),

  note('m5-cefr-self-check', 5, 'Self-check: business English levels (CEFR B1, B2, C1) for pitching and meetings', ['Cambridge English - Business qualifications', 'https://www.cambridgeenglish.org/exams-and-tests/qualifications/business/'], `
## A yardstick that is still current
Cambridge English describes business English at the CEFR levels B1, B2 and C1. According to Cambridge's own page, its Business English Certificates (BEC Preliminary, Vantage, Higher) are now offered only in China and have been discontinued elsewhere, so check the Cambridge page for what is available to you today.

## What each level can do in a pitch or meeting (our own summary)
- B1: can explain the idea in simple sentences, answer predictable questions, write a short clear email; needs time to prepare.
- B2: can present with a clear structure, handle most follow-up questions, negotiate simple points, write emails with the right tone; some errors remain under pressure.
- C1: can adapt style to the listener, handle unexpected and hostile questions fluently, use idioms and precise vocabulary, persuade and summarise complex points.

## A 10-minute self-check
Record a 90-second pitch. Listen once for structure (hook, problem, ask), once for language (tenses, articles, word choice), once for delivery (pace, pauses). Mark three things to fix and record again.
`),
];
