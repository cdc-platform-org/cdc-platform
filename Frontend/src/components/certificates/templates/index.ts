// Registry of certificate designs the teacher can choose from. To add a
// design: create <Name>Template.tsx using ./shared.tsx, add it here, and add
// a `certTemplate_<id>` label to every educatorHub.json locale.
import type React from 'react';
import type { CertificateContent } from './shared';
import ClassicTemplate from './ClassicTemplate';
import ModernTemplate from './ModernTemplate';
import KidsTemplate from './KidsTemplate';
import ElegantTemplate from './ElegantTemplate';
import DiplomaTemplate from './DiplomaTemplate';

export type TemplateId = 'classic' | 'modern' | 'kids' | 'elegant' | 'diploma';

export interface CertificateTemplate {
  id: TemplateId;
  Component: React.ComponentType<CertificateContent>;
  /** Uses the "Diploma" heading instead of "Certificate". */
  diplomaHeading?: boolean;
}

export const CERTIFICATE_TEMPLATES: CertificateTemplate[] = [
  { id: 'classic', Component: ClassicTemplate },
  { id: 'modern', Component: ModernTemplate },
  { id: 'kids', Component: KidsTemplate },
  { id: 'elegant', Component: ElegantTemplate },
  { id: 'diploma', Component: DiplomaTemplate, diplomaHeading: true },
];

export const DEFAULT_TEMPLATE: TemplateId = 'classic';

export function getTemplate(id: TemplateId): CertificateTemplate {
  return CERTIFICATE_TEMPLATES.find((t) => t.id === id) ?? CERTIFICATE_TEMPLATES[0];
}

export * from './shared';
