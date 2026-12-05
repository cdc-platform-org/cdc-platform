import { sanitizeProjectHtml as clean } from '../sanitizeProjectHtml';

describe('sanitizeProjectHtml (audit F6)', () => {
  it('keeps the formatting an admin legitimately writes', () => {
    const html = '<h2>Title</h2><p>Hello <strong>bold</strong> <em>it</em><br>next</p><ul><li>a</li></ul><a href="https://cdc.org.ge/x" target="_blank">link</a><img src="https://cdn.example/a.jpg" alt="a">';
    const out = clean(html);
    expect(out).toContain('<h2>Title</h2>');
    expect(out).toContain('<strong>bold</strong>');
    expect(out).toContain('<li>a</li>');
    expect(out).toContain('href="https://cdc.org.ge/x"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toContain('<img src="https://cdn.example/a.jpg" alt="a">');
  });

  it.each([
    ['script tag', '<p>a</p><script>alert(1)</script>', /script|alert/i],
    ['event handler', '<img src="https://x/a.png" onerror="alert(1)">', /onerror|alert/i],
    ['javascript: link', '<a href="javascript:alert(1)">x</a>', /javascript/i],
    ['obfuscated scheme', '<a href="jav\tascript:alert(1)">x</a>', /script:/i],
    ['data: image', '<img src="data:text/html;base64,PHNjcmlwdD4=">', /data:/i],
    ['iframe', '<iframe src="https://evil.example"></iframe><p>ok</p>', /iframe|evil/i],
    ['svg onload', '<svg onload="alert(1)"><circle/></svg>', /svg|onload|alert/i],
    ['style attribute', '<p style="background:url(javascript:alert(1))">x</p>', /style|javascript/i],
    ['form', '<form action="https://evil.example"><input name="p"></form>', /form|evil/i],
    ['comment trick', '<p>a</p><!--<script>alert(1)</script>-->', /script|alert/i],
    ['nested broken tags', '<scr<script>ipt>alert(1)</scr</script>ipt>', /<script/i],
  ])('removes %s', (_name, html, bad) => {
    expect(clean(html)).not.toMatch(bad);
  });

  it('keeps the text of unknown wrappers and escapes stray angle brackets', () => {
    expect(clean('<section><p>keep</p></section>')).toBe('<p>keep</p>');
    expect(clean('<p>1 &lt; 2</p>')).toBe('<p>1 &lt; 2</p>');
  });
});
