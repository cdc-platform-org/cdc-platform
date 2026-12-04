import { buildAllowedOriginPatterns, originMatches, standaloneAppOrigins } from '../corsOrigins';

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
});
