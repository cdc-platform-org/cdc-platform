// Knowledge curator: which URLs may be touched at all (the static first line of the SSRF defence).
import { UrlGuardError, domainOf, isAllowedHost, normalizeSourceUrl, parsePublicHttpsUrl } from '../urlGuard';

const ALLOWED = ['python.org', 'docs.python.org', 'www.figma.com', 'learn.microsoft.com']; // exact host names: no subdomain wildcard
const reject = (raw: string) => {
  try {
    parsePublicHttpsUrl(raw, ALLOWED);
  } catch (err) {
    return err instanceof UrlGuardError ? err.code : 'OTHER';
  }
  return 'ACCEPTED';
};

describe('isAllowedHost', () => {
  it('accepts exactly the listed host names, case and trailing dot ignored', () => {
    expect(isAllowedHost('python.org', ALLOWED)).toBe(true);
    expect(isAllowedHost('docs.python.org', ALLOWED)).toBe(true);
    expect(isAllowedHost('DOCS.Python.ORG.', ALLOWED)).toBe(true);
    expect(isAllowedHost('learn.microsoft.com', ALLOWED)).toBe(true);
  });

  it('does NOT accept other subdomains of a listed domain: a vendor parent domain can hold user-controlled sites', () => {
    expect(isAllowedHost('blog.python.org', ALLOWED)).toBe(false);
    expect(isAllowedHost('customer-site.figma.com', ALLOWED)).toBe(false);
    expect(isAllowedHost('figma.com', ALLOWED)).toBe(false); // only www.figma.com is listed here
    expect(isAllowedHost('a.b.docs.python.org', ALLOWED)).toBe(false);
  });

  it('refuses look-alikes, parents of a listed subdomain, IP literals and the empty host', () => {
    expect(isAllowedHost('python.org.evil.example', ALLOWED)).toBe(false);
    expect(isAllowedHost('evilpython.org', ALLOWED)).toBe(false);
    expect(isAllowedHost('microsoft.com', ALLOWED)).toBe(false); // only learn.microsoft.com is listed
    expect(isAllowedHost('127.0.0.1', ALLOWED)).toBe(false);
    expect(isAllowedHost('[::1]', ALLOWED)).toBe(false);
    expect(isAllowedHost('', ALLOWED)).toBe(false);
  });
});

describe('parsePublicHttpsUrl', () => {
  it('accepts a plain https page on an allow-listed host', () => {
    expect(parsePublicHttpsUrl('https://docs.python.org/3/tutorial/index.html', ALLOWED).hostname).toBe('docs.python.org');
    expect(parsePublicHttpsUrl('https://www.figma.com:443/downloads/', ALLOWED).hostname).toBe('www.figma.com');
  });

  it('refuses everything else with a reason', () => {
    expect(reject('not a url')).toBe('INVALID_URL');
    expect(reject('http://docs.python.org/')).toBe('NOT_HTTPS');
    expect(reject('ftp://docs.python.org/')).toBe('NOT_HTTPS');
    expect(reject('file:///etc/passwd')).toBe('NOT_HTTPS');
    expect(reject('https://user:pw@docs.python.org/')).toBe('CREDENTIALS');
    expect(reject('https://docs.python.org:8443/')).toBe('BAD_PORT');
    expect(reject('https://127.0.0.1/')).toBe('IP_LITERAL');
    expect(reject('https://[::ffff:127.0.0.1]/')).toBe('IP_LITERAL');
    expect(reject('https://169.254.169.254/latest/meta-data/')).toBe('IP_LITERAL');
    expect(reject('https://2130706433/')).toBe('IP_LITERAL'); // the decimal spelling of 127.0.0.1
    expect(reject('https://localhost/')).toBe('NOT_ALLOWED');
    expect(reject('https://python.org.evil.example/')).toBe('NOT_ALLOWED');
    expect(reject('https://evil.example/?next=https://python.org/')).toBe('NOT_ALLOWED');
  });

  it('does not let an @ or a backslash smuggle the host', () => {
    expect(reject('https://python.org@evil.example/')).toBe('CREDENTIALS');
    expect(reject('https://evil.example\\@python.org/')).toBe('NOT_ALLOWED');
  });
});

describe('normalizeSourceUrl / domainOf', () => {
  it('makes two spellings of one page the same key', () => {
    expect(normalizeSourceUrl('https://WWW.Figma.com/downloads/#top')).toBe(normalizeSourceUrl('https://www.figma.com/downloads?utm_source=x'));
    expect(normalizeSourceUrl('https://www.figma.com/downloads/')).toBe('https://www.figma.com/downloads');
  });

  it('keeps real query parameters and names the domain without www', () => {
    expect(normalizeSourceUrl('https://example.org/a?page=2&utm_medium=mail')).toBe('https://example.org/a?page=2');
    expect(domainOf('https://www.figma.com/downloads/')).toBe('figma.com');
    expect(domainOf('nonsense')).toBeNull();
  });
});
