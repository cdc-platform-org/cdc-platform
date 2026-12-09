/**
 * Flagship "Startup English" course - the catalogue of open sources its lessons and AI teacher rest on.
 * Every link was opened (HTTP 200, no paywall) on 2026-12-09; the seed checks them again (linkCheck.ts) before it writes
 * `verifiedAt`. Video segments are the publisher's own chapter marks. `note` is our wording, not a copy of the source.
 * To add a source: add it here, list its key in a lesson (curriculum/), re-run the seed.
 */
import type { CourseSource, SourceType } from './types';

const src = (key: string, moduleSlug: string, sourceType: SourceType, title: string, url: string, note: string, extra: Partial<CourseSource> = {}): CourseSource =>
  ({ key, moduleSlug, sourceType, title, url, note, ...extra });

const yt = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export const COURSE_SOURCES: CourseSource[] = [
  // Module 1 - hook and elevator pitch
  src('yc-pitch-talk', 'hook', 'article', 'Y Combinator Library: How to Pitch Your Startup', 'https://www.ycombinator.com/library/6q-how-to-pitch-your-startup',
    'Kevin Hale on packaging an idea for an investor: be clear first, say what you do before why and how, then be concise. A pitch is good when a non-expert can repeat it.'),
  src('yt-hale', 'hook', 'video', 'Video: Kevin Hale - How to Pitch Your Startup (Y Combinator)', yt('17XZGUX_9iM'),
    'The lecture behind the article, with example pitches. Watch the segment on being clear before writing your own one-liner.',
    { segments: [{ start: 308, label: 'Be clear' }, { start: 750, label: 'Example pitches' }, { start: 995, label: 'The "X for Y" format' }, { start: 1209, label: 'Be concise' }] }),
  src('wiki-elevator', 'hook', 'article', 'Wikipedia: Elevator pitch', 'https://en.wikipedia.org/wiki/Elevator_pitch',
    'Definition of the elevator pitch: a short spoken summary meant to open the next conversation, not to close a deal.'),

  // Module 2 - problem, solution, why now
  src('sequoia-plan', 'problem', 'article', 'Sequoia Capital: Writing a Business Plan', 'https://sequoiacap.com/article/writing-a-business-plan',
    'A compact outline of an investor story: company purpose, problem, solution, why now, market, competition, business model, team, financials.'),
  src('yc-seed-deck', 'problem', 'article', 'Y Combinator Library: How to build your seed round pitch deck', 'https://www.ycombinator.com/library/2u-how-to-build-your-seed-round-pitch-deck',
    'What each slide of a seed deck has to say, and why simple slides with one idea each work better than dense ones.'),
  src('wiki-value-prop', 'problem', 'article', 'Wikipedia: Value proposition', 'https://en.wikipedia.org/wiki/Value_proposition',
    'A value proposition states which customer gets which benefit and why it is better than the alternative.'),
  src('img-diffusion', 'problem', 'image', 'Diagram: Diffusion of innovation curve (Wikimedia Commons)', 'https://commons.wikimedia.org/wiki/File:DiffusionOfInnovation.png',
    'Adoption groups from innovators to laggards: useful to explain who your first customers are and why now.', { licence: 'CC BY 2.5' }),

  // Module 3 - market and traction
  src('wiki-tam', 'market', 'article', 'Wikipedia: Total addressable market', 'https://en.wikipedia.org/wiki/Total_addressable_market',
    'TAM is the whole revenue opportunity; the serviceable and obtainable parts narrow it to what the company can reach and win.'),
  src('pg-growth', 'market', 'article', 'Paul Graham: Startup = Growth', 'https://paulgraham.com/growth.html',
    'Why growth rate is the number that describes a startup, and why a weekly or monthly rate says more than a total.'),
  src('a16z-metrics', 'market', 'article', 'a16z: 16 Startup Metrics', 'https://a16z.com/16-startup-metrics/',
    'How investors read bookings versus revenue, recurring revenue, gross profit, CAC, LTV and growth, and which presentations of them mislead.'),
  src('img-funnel', 'market', 'image', 'Diagram: Purchase funnel (Wikimedia Commons)', 'https://commons.wikimedia.org/wiki/File:Purchase-funnel-diagram.svg',
    'A funnel picture for explaining where signals come from: awareness, interest, decision, action.', { licence: 'CC BY 3.0' }),

  // Module 4 - business model and unit economics
  src('wiki-cac', 'model', 'article', 'Wikipedia: Customer acquisition cost', 'https://en.wikipedia.org/wiki/Customer_acquisition_cost',
    'CAC: what it costs to win one new customer, from sales and marketing spend.'),
  src('wiki-ltv', 'model', 'article', 'Wikipedia: Customer lifetime value', 'https://en.wikipedia.org/wiki/Customer_lifetime_value',
    'LTV: the value one customer brings over the whole relationship, usually counted on margin rather than revenue.'),
  src('wiki-gross-margin', 'model', 'article', 'Wikipedia: Gross margin', 'https://en.wikipedia.org/wiki/Gross_margin',
    'Gross margin: revenue minus the cost of goods sold, as a share of revenue.'),
  src('wiki-burn', 'model', 'article', 'Wikipedia: Burn rate', 'https://en.wikipedia.org/wiki/Burn_rate',
    'Burn rate is how fast a company spends its cash; runway is how long the cash lasts at that rate.'),
  src('a16z-more-metrics', 'model', 'article', 'a16z: 16 More Startup Metrics', 'https://a16z.com/16-more-startup-metrics/',
    'A second set of metrics, including burn and the difference between gross and net figures.'),
  src('img-bmc', 'model', 'image', 'Diagram: Business Model Canvas (Wikimedia Commons)', 'https://commons.wikimedia.org/wiki/File:Business_Model_Canvas.png',
    'One page with the nine blocks of a business model; point at customers, value and revenue streams while you speak.', { licence: 'CC BY-SA 1.0' }),
  src('img-breakeven', 'model', 'image', 'Diagram: Break-even point (Wikimedia Commons)', 'https://commons.wikimedia.org/wiki/File:Break-even-point_vector.svg',
    'Where revenue covers costs: a picture for explaining margin and the path to profitability.', { licence: 'CC BY-SA 3.0' }),

  // Module 5 - product and demo storytelling
  src('yc-deck-design', 'demo', 'article', 'Y Combinator: How to Design a Better Pitch Deck', 'https://www.ycombinator.com/blog/how-to-design-a-better-pitch-deck',
    'Slides should be legible, simple and obvious: one idea per slide, readable from the back of the room.'),
  src('stripe-pitching', 'demo', 'article', 'Stripe Atlas: Pitching your early-stage startup', 'https://stripe.com/guides/atlas/pitching',
    'Know the audience and tell the product as a story about the customer instead of a list of features.'),
  src('bbc-english-at-work', 'demo', 'article', 'BBC Learning English: English at Work', 'https://www.bbc.co.uk/learningenglish/english/features/english-at-work',
    'Free workplace English episodes with phrases for presenting, explaining and negotiating.'),
  src('bc-business', 'demo', 'article', 'British Council LearnEnglish: Business English', 'https://learnenglish.britishcouncil.org/free-resources/business',
    'Free business English practice: meetings, presentations, emails and polite phrasing.'),

  // Module 6 - tough questions and objections
  src('pg-convince', 'qa', 'article', 'Paul Graham: How to Convince Investors', 'https://paulgraham.com/convince.html',
    'Convince yourself first, then explain it plainly: honesty and a clear view of the weak points persuade more than salesmanship.'),
  src('hubspot-questions', 'qa', 'article', 'HubSpot for Startups: 19 unexpected investor questions', 'https://www.hubspot.com/startups/resources/19-unexpected-investor-questions',
    'Hard questions seed founders meet, with guidance on how to shape the answers.'),
  src('yt-lecture19', 'qa', 'video', 'Video: How to Start a Startup, lecture 19 - investor meeting roleplay', yt('SHAh6WKBgiE'),
    'Three parts: sales, how to talk to investors, and a roleplay of an investor meeting. Watch the roleplay near the end.', { licence: 'CC BY-NC-ND 2.5' }),
  src('yt-harris', 'qa', 'video', 'Video: Aaron Harris - How to Get Meetings with Investors (Y Combinator)', yt('Jzz4AEIddzY'),
    'Meeting types, the follow-up and the decision meeting, with audience questions at the end.',
    { segments: [{ start: 1370, label: 'Meeting types' }, { start: 1594, label: 'Follow-up' }, { start: 1932, label: 'Things to remember' }, { start: 2284, label: 'Q&A' }] }),

  // Module 7 - full pitch and live simulation
  src('yc-demo-day', 'full-pitch', 'article', 'Y Combinator: A Guide to Demo Day Presentations', 'https://www.ycombinator.com/blog/guide-to-demo-day-pitches/',
    'How to build a short demo day talk: few slides, a clear story, rehearsed out loud.'),
  src('pg-present', 'full-pitch', 'article', 'Paul Graham: How to Present to Investors', 'https://paulgraham.com/investors.html',
    'Say what you do early, show the demo fast, name a few things people will remember, and speak slowly.'),
  src('yt-seibel', 'full-pitch', 'video', 'Video: Michael Seibel - How to pitch a seed stage startup (SaaStr)', yt('lw2X3PxKlAY'),
    'A seed pitch seen from the investor side: short, plain and specific.'),
  src('img-funding-cycle', 'full-pitch', 'image', 'Diagram: Startup financing cycle (Wikimedia Commons)', 'https://commons.wikimedia.org/wiki/File:Startup_financing_cycle.svg',
    'Funding stages from seed to later rounds: helps to say where you are and what this round buys.', { licence: 'CC BY-SA 3.0' }),
];

export const sourceByKey = new Map(COURSE_SOURCES.map((s) => [s.key, s]));
