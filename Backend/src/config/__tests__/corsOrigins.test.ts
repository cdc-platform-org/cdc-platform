import { aiaAppOrigins, buildAllowedOriginPatterns, originMatches, pickReturnOrigin, standaloneAppOrigins, standaloneReturnOrigin } from '../corsOrigins';

describe('CORS origins', () => {
  it('always allows the main site and, by default, the standalone CNC DXF app', () => {
    const list = buildAllowedOriginPatterns({ NODE_ENV: 'production' });
    expect(list).toEqual(expect.arrayContaining(['https://cdc.org.ge', 'https://www.cdc.org.ge', 'https://dxf.cdc.org.ge']));
    expect(list).not.toContain('http://localhost:3000');
  });

  it('takes standalone hosts from CNC_DXF_HOSTS (https only, normalised)', () => {
    expect(standaloneAppOrigins(' dxf.cdc.org.ge, https://CleanDXF.com:443/ ')).toEqual(['https://dxf.cdc.org.ge', 'https://cleandxf.com']);
    expect(standaloneAppOrigins('')).toEqual(['https://dxf.cdc.org.ge']);
    const list = buildAllowedOriginPatterns({ NODE_ENV: 'production', CNC_DXF_HOSTS: 'cleandxf.com' });
    expect(list).toContain('https://cleandxf.com');
    expect(list).not.toContain('http://cleandxf.com');
  });

  it('allows the local dxf.localhost only outside production', () => {
    expect(buildAllowedOriginPatterns({ NODE_ENV: 'test' })).toContain('http://dxf.localhost:3000');
  });

  it('matches exact origins and https wildcards only', () => {
    expect(originMatches('https://dxf.cdc.org.ge', 'https://dxf.cdc.org.ge')).toBe(true);
    expect(originMatches('https://dxf.cdc.org.ge.evil.com', 'https://dxf.cdc.org.ge')).toBe(false);
    expect(originMatches('https://a.vercel.app', '*.vercel.app')).toBe(true);
    expect(originMatches('http://a.vercel.app', '*.vercel.app')).toBe(false);
  });

  it('sends the browser back only to an exact standalone app origin, else to the main site', () => {
    const env = { NODE_ENV: 'production', FRONTEND_URL: 'https://cdc.org.ge' } as NodeJS.ProcessEnv;
    expect(standaloneReturnOrigin('https://dxf.cdc.org.ge', env)).toBe('https://dxf.cdc.org.ge');
    expect(standaloneReturnOrigin('https://DXF.cdc.org.ge/', env)).toBe('https://dxf.cdc.org.ge');
    expect(standaloneReturnOrigin('http://dxf.cdc.org.ge', env)).toBeNull();
    expect(standaloneReturnOrigin('https://dxf.cdc.org.ge.evil.com', env)).toBeNull();
    expect(standaloneReturnOrigin('https://evil.com', env)).toBeNull();
    expect(standaloneReturnOrigin('https://www.cdc.org.ge', env)).toBeNull();
    expect(standaloneReturnOrigin(['https://dxf.cdc.org.ge'], env)).toBeNull();
    expect(standaloneReturnOrigin('http://dxf.localhost:3000', env)).toBeNull();
    expect(pickReturnOrigin('https://evil.com', env)).toBe('https://cdc.org.ge');
    expect(pickReturnOrigin(undefined, env)).toBe('https://cdc.org.ge');
    expect(pickReturnOrigin('https://dxf.cdc.org.ge', env)).toBe('https://dxf.cdc.org.ge');
  });

  it('trusts no Aia domain until AIA_HOSTS names one (opt-in), in CORS and in the return-origin allow-list', () => {
    expect(aiaAppOrigins('')).toEqual([]);
    expect(aiaAppOrigins(undefined)).toEqual([]);
    const off = { NODE_ENV: 'production', FRONTEND_URL: 'https://cdc.org.ge' } as NodeJS.ProcessEnv;
    expect(buildAllowedOriginPatterns(off)).not.toContain('https://aia.cdc.org.ge');
    expect(standaloneReturnOrigin('https://aia.cdc.org.ge', off)).toBeNull();
    expect(pickReturnOrigin('https://aia.cdc.org.ge', off)).toBe('https://cdc.org.ge');
  });

  it('adds the Aia domain (AIA_HOSTS=aia.cdc.org.ge) to CORS and to the return-origin allow-list', () => {
    expect(aiaAppOrigins(' Aia.CDC.org.ge:443, https://aia.example.com/ ')).toEqual(['https://aia.cdc.org.ge', 'https://aia.example.com']);
    const prod = { NODE_ENV: 'production', FRONTEND_URL: 'https://cdc.org.ge', AIA_HOSTS: 'aia.cdc.org.ge' } as NodeJS.ProcessEnv;
    expect(buildAllowedOriginPatterns(prod)).toContain('https://aia.cdc.org.ge');
    expect(buildAllowedOriginPatterns(prod)).not.toContain('http://aia.localhost:3000');
    expect(buildAllowedOriginPatterns({ NODE_ENV: 'test' })).toContain('http://aia.localhost:3000');
    expect(standaloneReturnOrigin('https://aia.cdc.org.ge', prod)).toBe('https://aia.cdc.org.ge');
    expect(standaloneReturnOrigin('https://AIA.cdc.org.ge/', prod)).toBe('https://aia.cdc.org.ge');
    expect(standaloneReturnOrigin('http://aia.cdc.org.ge', prod)).toBeNull();
    expect(standaloneReturnOrigin('https://aia.cdc.org.ge.evil.com', prod)).toBeNull();
    expect(standaloneReturnOrigin('https://evil.com/aia.cdc.org.ge', prod)).toBeNull();
    expect(standaloneReturnOrigin('http://aia.localhost:3000', prod)).toBeNull();
    expect(standaloneReturnOrigin('http://aia.localhost:3000', { NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe('http://aia.localhost:3000');
    expect(pickReturnOrigin('https://aia.cdc.org.ge', prod)).toBe('https://aia.cdc.org.ge');
    expect(pickReturnOrigin('https://aia.cdc.org.ge.evil.com', prod)).toBe('https://cdc.org.ge');
    // A custom AIA_HOSTS replaces the default, so the old domain stops being trusted.
    expect(standaloneReturnOrigin('https://aia.cdc.org.ge', { ...prod, AIA_HOSTS: 'aia.example.com' } as NodeJS.ProcessEnv)).toBeNull();
  });
});
