/**
 * Catalog results, one grid per kind of product (AI ready-made / video courses / live trainings / AI teachers),
 * so the kinds are never mixed in one grid. Filtering stays in pages/courses/index.tsx.
 */
import type { ReactNode } from 'react';

export default function CatalogSections({ sections, showHeadings }: { sections: { key: string; title: string; cards: ReactNode[] }[]; showHeadings: boolean }) {
  return (
    <div data-testid="course-grid" className="space-y-10">
      {sections.filter((s) => s.cards.length > 0).map((s) => (
        <section key={s.key} data-testid={`catalog-section-${s.key}`} aria-label={s.title}>
          {showHeadings && <h2 className="mb-4 text-lg font-extrabold text-cdc-ink">{s.title}</h2>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">{s.cards}</div>
        </section>
      ))}
    </div>
  );
}
