/** Lesson catalog grouped by app and level, with "What do you want to do?" search and progress. */
import { useMemo, useState } from 'react';
import { ChevronRight, CircleCheck, CircleDashed, Search, Trophy } from 'lucide-react';
import { LESSONS, groupByApp, searchLessons, t } from '../lessons';
import type { Lang, Lesson } from '../lessons/types';
import type { Progress } from '../shared/storage';
import { APP_LABEL, LEVEL_LABEL, s } from './strings';

function Row({ lesson, lang, progress, onOpen }: { lesson: Lesson; lang: Lang; progress: Progress; onOpen: (id: string) => void }) {
  const p = progress[lesson.id];
  const done = !!p?.stepsDone && (!lesson.practice || !!p?.practicePassed);
  return (
    <li>
      <button type="button" className="lesson" onClick={() => onOpen(lesson.id)}>
        <span className={`state ${done ? 'done' : p?.stepsDone ? 'half' : ''}`} aria-label={done ? s('done', lang) : undefined}>
          {done ? <CircleCheck size={18} /> : <CircleDashed size={18} />}
        </span>
        <span className="meta">
          <span className="title">{t(lesson.title, lang)}</span>
          <span className="sub">
            {t(LEVEL_LABEL[lesson.level], lang)} · {lesson.steps.length} {s('steps', lang).toLowerCase()}
            {lesson.practice ? ` · ${s('practice', lang).toLowerCase()}` : ''}
          </span>
        </span>
        <ChevronRight size={16} className="chev" aria-hidden="true" />
      </button>
    </li>
  );
}

export function Catalog({ lang, progress, onOpen }: { lang: Lang; progress: Progress; onOpen: (id: string) => void }) {
  const [q, setQ] = useState('');
  const results = useMemo(() => (q.trim() ? searchLessons(q) : null), [q]);
  const total = LESSONS.length;
  const finished = LESSONS.filter((l) => progress[l.id]?.stepsDone && (!l.practice || progress[l.id]?.practicePassed)).length;

  return (
    <div className="catalog">
      <label className="search">
        <span className="label">{s('searchLabel', lang)}</span>
        <span className="field">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={q} placeholder={s('searchPlaceholder', lang)} onChange={(e) => setQ(e.target.value)} />
        </span>
      </label>

      <div className="progress" aria-label={s('progress', lang)}>
        <Trophy size={16} aria-hidden="true" />
        <span>
          {s('progress', lang)}: {finished}/{total}
        </span>
        <span className="meter">
          <i style={{ width: `${Math.round((finished / total) * 100)}%` }} />
        </span>
      </div>

      {results ? (
        results.length ? (
          <ul className="list">
            {results.map((l) => (
              <Row key={l.id} lesson={l} lang={lang} progress={progress} onOpen={onOpen} />
            ))}
          </ul>
        ) : (
          <p className="muted">{s('noResults', lang)}</p>
        )
      ) : (
        groupByApp().map((g) => (
          <section key={g.app} className="group">
            <h2>{t(APP_LABEL[g.app], lang)}</h2>
            <ul className="list">
              {g.lessons.map((l) => (
                <Row key={l.id} lesson={l} lang={lang} progress={progress} onOpen={onOpen} />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
