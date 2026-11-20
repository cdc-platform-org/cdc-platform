/** Shared worksheet editor/print layout so reopening a saved sheet keeps the answer key separate. */
import RichTextEditor from '../../../shared/RichTextEditor';
import MarkdownContent from '../../../shared/MarkdownContent';
import type { WorksheetContent } from './materialContent';
import type { T } from './toolKit';

export default function WorksheetContentEditor({ t, value, onChange, printKey, onPrintKeyChange, printAreaId }: {
  t: T; value: WorksheetContent; onChange: (value: WorksheetContent) => void;
  printKey: boolean; onPrintKeyChange: (checked: boolean) => void; printAreaId: string;
}) {
  return (
    <>
      <div className="no-print grid gap-4 xl:grid-cols-2">
        <div>
          <h3 className="text-sm font-black mb-2">{t('worksheetStudentSheet')}</h3>
          <RichTextEditor value={value.studentSheet} onChange={studentSheet => onChange({ ...value, studentSheet })} rows={22} />
        </div>
        <div>
          <h3 className="text-sm font-black mb-2">{t('worksheetAnswerKey')}</h3>
          <RichTextEditor value={value.answerKey} onChange={answerKey => onChange({ ...value, answerKey })} rows={22} />
        </div>
      </div>
      <label className="no-print mt-3 inline-flex min-h-[44px] items-center gap-2 text-xs font-bold text-cdc-ink cursor-pointer">
        <input type="checkbox" checked={printKey} onChange={e => onPrintKeyChange(e.target.checked)} />{t('worksheetPrintKey')}
      </label>
      <div id={printAreaId} className="print-only" data-testid="worksheet-print">
        <MarkdownContent content={value.studentSheet} />
        {printKey && <div className="print-page-break" data-testid="worksheet-print-key"><MarkdownContent content={value.answerKey} /></div>}
      </div>
    </>
  );
}
