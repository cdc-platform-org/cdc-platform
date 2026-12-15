// htmlToText runs on pages downloaded from the internet, so it must stay linear on hostile input
// (a long run of spaces with no newline used to make the old trailing-whitespace regex quadratic).
import { htmlToText } from '../../courseMentorAgent/sources/fileExtractors';

describe('htmlToText on hostile pages', () => {
  it('stays fast on a huge run of spaces and tabs', () => {
    const started = Date.now();
    const text = htmlToText(`<html><body><main><p>Start${' \t'.repeat(150_000)}end</p></main></body></html>`);
    // Linear takes well under a second; the quadratic regex needed minutes. 5 s keeps the guard but survives a loaded CI runner.
    expect(Date.now() - started).toBeLessThan(5000);
    expect(text).toContain('Start');
    expect(text).toContain('end');
  });

  it('still tidies ordinary pages: headings as Markdown, no trailing blanks, no triple newlines', () => {
    const text = htmlToText('<html><body><nav>menu</nav><main><h1>Title</h1><p>one   </p><p>two</p><script>alert(1)</script></main></body></html>');
    expect(text).toContain('# Title');
    expect(text).not.toContain('menu');
    expect(text).not.toContain('alert');
    expect(text).not.toMatch(/[ \t]\n/);
    expect(text).not.toMatch(/\n{3,}/);
  });
});
