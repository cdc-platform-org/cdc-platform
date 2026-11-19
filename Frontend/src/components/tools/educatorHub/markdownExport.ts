/**
 * Markdown -> Word / plain text for the Educator Hub export buttons.
 * The AI returns Markdown; before this the DOCX and TXT exports wrote the raw
 * markup ("### **Subject:**", "| a | b |") into the teacher's document.
 * Handles headings, bullet / numbered lists, **bold** / *italic* runs, tables
 * and horizontal rules — the shapes the hub's prompts actually produce.
 */

export type MdBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullet'; text: string; ordered: boolean }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'rule' }
  | { kind: 'blank' };

const TABLE_DIVIDER = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
}

export function parseMarkdown(markdown: string): MdBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { blocks.push({ kind: 'blank' }); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { blocks.push({ kind: 'rule' }); continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading) { blocks.push({ kind: 'heading', level: Math.min(3, heading[1].length) as 1 | 2 | 3, text: heading[2] }); continue; }
    if (trimmed.startsWith('|') && i + 1 < lines.length && TABLE_DIVIDER.test(lines[i + 1].trim())) {
      const rows = [splitRow(trimmed)];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(splitRow(lines[i])); i++; }
      i--;
      blocks.push({ kind: 'table', rows });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) { blocks.push({ kind: 'bullet', text: bullet[1], ordered: false }); continue; }
    const ordered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (ordered) { blocks.push({ kind: 'bullet', text: `${ordered[1]}. ${ordered[2]}`, ordered: true }); continue; }
    blocks.push({ kind: 'paragraph', text: trimmed });
  }
  return blocks;
}

/** Inline markup -> runs with bold / italic flags. */
export function inlineRuns(text: string): { text: string; bold: boolean; italic: boolean }[] {
  const runs: { text: string; bold: boolean; italic: boolean }[] = [];
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index! > last) runs.push({ text: text.slice(last, match.index), bold: false, italic: false });
    const token = match[0];
    const bold = token.startsWith('**') || token.startsWith('__');
    runs.push({ text: token.slice(bold ? 2 : 1, bold ? -2 : -1), bold, italic: !bold });
    last = match.index! + token.length;
  }
  if (last < text.length) runs.push({ text: text.slice(last), bold: false, italic: false });
  return runs.map(run => ({ ...run, text: run.text.replace(/`/g, '') }));
}

export function markdownToPlainText(markdown: string): string {
  return parseMarkdown(markdown).map(block => {
    switch (block.kind) {
      case 'heading': return inlineRuns(block.text).map(r => r.text).join('').toUpperCase();
      case 'paragraph': return inlineRuns(block.text).map(r => r.text).join('');
      case 'bullet': return `${block.ordered ? '' : '• '}${inlineRuns(block.text).map(r => r.text).join('')}`;
      case 'table': return block.rows.map(row => row.map(cell => inlineRuns(cell).map(r => r.text).join('')).join('\t')).join('\n');
      case 'rule': return '';
      default: return '';
    }
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function markdownToDocxChildren(markdown: string): Promise<unknown[]> {
  const { Paragraph, HeadingLevel, TextRun, Table, TableRow, TableCell, WidthType } = await import('docx');
  const runs = (text: string, forceBold = false) => inlineRuns(text).map(r => new TextRun({ text: r.text, bold: r.bold || forceBold, italics: r.italic }));
  const children: unknown[] = [];
  for (const block of parseMarkdown(markdown)) {
    if (block.kind === 'heading') {
      const level = block.level === 1 ? HeadingLevel.HEADING_1 : block.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      children.push(new Paragraph({ heading: level, children: runs(block.text) }));
    } else if (block.kind === 'paragraph') {
      children.push(new Paragraph({ children: runs(block.text) }));
    } else if (block.kind === 'bullet') {
      children.push(block.ordered ? new Paragraph({ children: runs(block.text) }) : new Paragraph({ bullet: { level: 0 }, children: runs(block.text) }));
    } else if (block.kind === 'table') {
      const width = block.rows[0]?.length || 1;
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: block.rows.map((row, r) => new TableRow({
          children: Array.from({ length: width }, (_, c) => new TableCell({ children: [new Paragraph({ children: runs(row[c] ?? '', r === 0) })] })),
        })),
      }));
    } else if (block.kind === 'blank') {
      children.push(new Paragraph({ children: [] }));
    }
  }
  return children;
}
