// One printable A4-landscape certificate in the chosen design. The designs
// live in ./templates/ (registry: templates/index.ts); CertificateBuilder.tsx
// owns the form, preview scaling and printing.
import React from 'react';
import { CertificateContent, TemplateId, getTemplate } from './templates';

export type CertificateType = 'WEEKLY_STAR' | 'COURSE_COMPLETION' | 'OLYMPIAD_WINNER' | 'CUSTOM';
export type { CertificateContent, TemplateId } from './templates';
export { SHEET_WIDTH_MM, SHEET_HEIGHT_MM } from './templates';

export default function CertificateSheet({ template, ...content }: CertificateContent & { template: TemplateId }) {
  const { Component } = getTemplate(template);
  return <Component {...content} />;
}
