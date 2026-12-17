import { DEFAULT_MUSIC_VOLUME, musicFor, readDefaultMusicSetting } from '../defaultMusic';

const site = { url: 'https://cdn.example/music-site.mp3', volume: 0.12, name: 'CDC background.mp3', enabled: true };

describe('musicFor (which music the player gets)', () => {
  it("keeps a tutorial's own music", () => {
    expect(musicFor({ music: { url: 'https://cdn.example/own.mp3', volume: 0.3 } }, site)).toEqual({ url: 'https://cdn.example/own.mp3', volume: 0.3 });
  });
  it('gives every other tutorial (slides or screen recording) the site music', () => {
    expect(musicFor({}, site)).toEqual({ url: site.url, volume: 0.12 });
    expect(musicFor(undefined, site)).toEqual({ url: site.url, volume: 0.12 });
  });
  it('gives none when the site music is switched off or not uploaded', () => {
    expect(musicFor({}, { ...site, enabled: false })).toBeNull();
    expect(musicFor({}, null)).toBeNull();
  });
});

describe('readDefaultMusicSetting (stored JSON is checked, never trusted)', () => {
  it('reads a valid setting', () => {
    expect(readDefaultMusicSetting({ defaultMusic: site })).toEqual(site);
  });
  it('drops anything that is not an https URL or has no usable volume', () => {
    expect(readDefaultMusicSetting({ defaultMusic: { ...site, url: 'javascript:alert(1)' } })).toBeNull();
    expect(readDefaultMusicSetting({ defaultMusic: { ...site, url: 'http://cdn.example/a.mp3' } })).toBeNull();
    expect(readDefaultMusicSetting({ defaultMusic: { ...site, volume: 'loud' } })).toEqual({ ...site, volume: DEFAULT_MUSIC_VOLUME });
    expect(readDefaultMusicSetting({ defaultMusic: { ...site, volume: 7 } })).toEqual({ ...site, volume: 1 });
    expect(readDefaultMusicSetting(null)).toBeNull();
    expect(readDefaultMusicSetting({})).toBeNull();
  });
  it('treats a missing enabled flag as on and caps the name', () => {
    const { enabled: _e, ...noFlag } = site;
    expect(readDefaultMusicSetting({ defaultMusic: { ...noFlag, name: 'x'.repeat(300) } })).toEqual({ ...site, name: 'x'.repeat(120) });
  });
});
