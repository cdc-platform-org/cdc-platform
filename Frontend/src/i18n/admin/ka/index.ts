// Georgian strings for the admin panel, keyed by the English source text
// passed to at()/atf() (see ../runtime.ts). Enum badge values use the
// `enum:VALUE` key form (atEnum). Split by area to keep each file small;
// `npm run check:admin-i18n` fails when an at() string has no entry here.
import { KA_CONTENT } from './content';
import { KA_ENUMS } from './enums';
import { KA_ETSY } from './etsy';
import { KA_FINANCE } from './finance';
import { KA_LEARNING } from './learning';
import { KA_MARKET } from './market';
import { KA_NFC_CARDS } from './nfcCards';
import { KA_BANNERS_QR } from './bannersQr';
import { KA_AIA_HUB } from './aiaHub';
import { KA_AIA_KNOWLEDGE_HUB } from './aiaKnowledgeHub';
import { KA_PEOPLE } from './people';
import { KA_STUDIO } from './studio';
import { KA_STUDIO_FORMATS } from './studioFormats';
import { KA_SYSTEM } from './system';
import { KA_SOCIAL_FORMATS } from './socialFormats';
import { KA_PLANNER_PUBLISH } from './plannerPublish';
import { KA_ACCESS_PDF } from './accessPdf';
import { KA_UPDATE_EMAILS } from './updateEmails';
import { KA_OFFICE_TUTOR } from './officeTutor';
import { KA_REVOICE } from './revoice';
import { KA_COURSE_EDITOR } from './courseEditor';
import { KA_PROJECTS_EDITOR } from './projectsEditor';
import { KA_COURSE_RAG_SOURCES } from './courseRagSources';

export const KA: Record<string, string> = {
  ...KA_ENUMS,
  ...KA_SYSTEM,
  ...KA_PEOPLE,
  ...KA_LEARNING,
  ...KA_MARKET,
  ...KA_NFC_CARDS,
  ...KA_BANNERS_QR,
  ...KA_AIA_HUB,
  ...KA_AIA_KNOWLEDGE_HUB,
  ...KA_CONTENT,
  ...KA_FINANCE,
  ...KA_ETSY,
  ...KA_STUDIO_FORMATS,
  ...KA_STUDIO,
  ...KA_SOCIAL_FORMATS,
  ...KA_PLANNER_PUBLISH,
  ...KA_ACCESS_PDF,
  ...KA_UPDATE_EMAILS,
  ...KA_OFFICE_TUTOR,
  ...KA_REVOICE,
  ...KA_COURSE_EDITOR,
  ...KA_PROJECTS_EDITOR,
  ...KA_COURSE_RAG_SOURCES,
};
