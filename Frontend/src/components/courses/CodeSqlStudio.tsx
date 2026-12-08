/**
 * @fileoverview 2-in-1 Frontend Code Sandbox (HTML/CSS/JS) & SQL Query Lab Studio.
 * The front-end lab (tabs, live preview, console, local autosave, hand-in, Aia guided tour) lives in
 * codeStudio/FrontendLab.tsx; this file holds the mode switch and the SQL lab (utils/sqlSimulatorEngine.ts).
 * Used by /dashboard/tools/code-studio (?mode=code|sql, ?tour=1, ?lesson=<personal lesson id>) and the course player.
 */

import { useRef, useState } from 'react';
import { Code2, Database, Play, RotateCcw, Upload } from 'lucide-react';
import { SqlSandboxSession, SqlExecutionResult } from '../../utils/sqlSimulatorEngine';
import FrontendLab from './codeStudio/FrontendLab';

interface CodeSqlStudioProps {
  lang?: string;
  onSubmitWork?: (file: File) => Promise<void>;
  initialMode?: 'frontend' | 'sql';
  /** A personal-course lesson the front-end work is handed in to (drafts are kept per lesson on this device). */
  lessonId?: string | null;
  /** Start the Aia guided tour of the front-end lab. */
  tour?: boolean;
  taskText?: string | null;
}

const DEFAULT_HTML = `<div class="card">
  <span class="badge">CDC DEV LAB</span>
  <h2>Interactive Student Card</h2>
  <p id="status">Ready to build and test live code.</p>
  <button id="btn">Run Action</button>
</div>`;

const DEFAULT_CSS = `body {
  margin: 0;
  font-family: system-ui, sans-serif;
  background: #090d16;
  color: #f8fafc;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
}
.card {
  background: #111827;
  border: 1px solid #1e293b;
  border-radius: 16px;
  padding: 24px;
  max-width: 340px;
  box-shadow: 0 20px 50px rgba(0,0,0,0.45);
}
.badge {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: #38bdf8;
}
button {
  margin-top: 12px;
  background: #0284c7;
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 8px 14px;
  font-weight: 700;
  cursor: pointer;
}`;

const DEFAULT_JS = `document.getElementById('btn')?.addEventListener('click', () => {
  const el = document.getElementById('status');
  if (el) el.textContent = '✓ JavaScript event executed successfully!';
});`;

const DEFAULT_SQL = `SELECT id, name, track, score, city
FROM students
WHERE score >= 90
ORDER BY score DESC;`;

const STARTER = { html: DEFAULT_HTML, css: DEFAULT_CSS, js: DEFAULT_JS };

export default function CodeSqlStudio({ lang = 'ka', onSubmitWork, initialMode = 'frontend', lessonId, tour, taskText }: CodeSqlStudioProps) {
  const isKa = lang === 'ka';
  const [mode, setMode] = useState<'frontend' | 'sql'>(initialMode);

  // SQL Lab state
  const sqlSessionRef = useRef<SqlSandboxSession>(new SqlSandboxSession());
  const [sqlQuery, setSqlQuery] = useState(DEFAULT_SQL);
  const [sqlResult, setSqlResult] = useState<SqlExecutionResult>(() =>
    sqlSessionRef.current.execute(DEFAULT_SQL)
  );

  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);

  const runSql = () => {
    setSqlResult(sqlSessionRef.current.execute(sqlQuery));
  };

  const resetSql = () => {
    sqlSessionRef.current.reset();
    setSqlQuery(DEFAULT_SQL);
    setSqlResult(sqlSessionRef.current.execute(DEFAULT_SQL));
  };

  const handleSubmitDeliverable = async () => {
    if (!onSubmitWork) return;
    setSubmitting(true);
    setSubmittedOk(false);
    try {
      // The front-end lab hands in its own work (FrontendLab.tsx); this button is the SQL lab's.
      const content = `-- SQL Assignment Deliverable\n${sqlQuery}\n\n-- Result: ${sqlResult.message}\n${JSON.stringify(sqlResult.rows, null, 2)}`;
      const file = new File([content], `sql-lab-${Date.now()}.sql`, { type: 'text/plain' });
      await onSubmitWork(file);
      setSubmittedOk(true);
      setTimeout(() => setSubmittedOk(false), 4000);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0d1117] text-slate-100 overflow-hidden shadow-2xl">
      {/* Top Studio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#161b22] border-b border-slate-800 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode('frontend')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold cursor-pointer border-none ${
              mode === 'frontend' ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Frontend Sandbox (HTML/CSS/JS)
          </button>
          <button
            type="button"
            onClick={() => setMode('sql')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold cursor-pointer border-none ${
              mode === 'sql' ? 'bg-purple-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            SQL Database Lab
          </button>
        </div>

        {onSubmitWork && mode === 'sql' && (
          <button
            type="button"
            onClick={handleSubmitDeliverable}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3.5 py-1.5 font-bold text-white cursor-pointer border-none"
          >
            <Upload className="w-3.5 h-3.5" />
            {submitting
              ? isKa
                ? 'იგზავნება...'
                : 'Submitting...'
              : submittedOk
                ? isKa
                  ? '✓ ჩაბარებულია'
                  : '✓ Submitted'
                : isKa
                  ? 'დავალებად გაგზავნა'
                  : 'Submit to Lesson'}
          </button>
        )}
      </div>

      {mode === 'frontend' ? (
        <FrontendLab lang={lang} starter={STARTER} lessonId={lessonId} onSubmitFile={onSubmitWork} tour={tour} taskText={taskText} />
      ) : (
        <div className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-2">
              {sqlSessionRef.current.getSchemaSummary().map((s) => (
                <span key={s.table} className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1 font-mono text-[11px] text-slate-300">
                  <b className="text-purple-400">{s.table}</b> ({s.columns.join(', ')})
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runSql}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer border-none"
              >
                <Play className="w-3.5 h-3.5" /> {isKa ? 'გაშვება (Run SQL)' : 'Run Query'}
              </button>
              <button
                type="button"
                onClick={resetSql}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 font-semibold text-slate-300 cursor-pointer border-none"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset DB
              </button>
            </div>
          </div>

          <textarea
            value={sqlQuery}
            onChange={(e) => setSqlQuery(e.target.value)}
            rows={5}
            className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 font-mono text-xs text-cyan-200 focus:outline-none focus:border-purple-500"
          />

          {sqlResult.error ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300 font-mono">
              {sqlResult.error}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-emerald-400 font-semibold">{sqlResult.message}</p>
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-900 text-slate-300">
                    <tr>
                      {sqlResult.columns.map((col) => (
                        <th key={col} className="px-3 py-2 border-b border-slate-800 font-mono">{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sqlResult.rows.map((row, idx) => (
                      <tr key={idx} className="border-b border-slate-800/60 hover:bg-slate-900/50">
                        {sqlResult.columns.map((col) => (
                          <td key={col} className="px-3 py-2 font-mono text-slate-200">{String(row[col] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}