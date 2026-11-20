/** Mock provider/API responses without bypassing the actual React tool screens or browser editors. */
import type { Page, Route } from '@playwright/test';

export const user = { id: 'qa-user', email: 'qa@example.test', name: 'QA Teacher', role: 'Student', status: 'APPROVED', adminRole: 'MANAGER', termsAcceptedAt: '2026-11-20T00:00:00Z' };
export const access = { allowed: true, source: 'ADMIN', accessEndsAt: null, lockedReason: null,
  trial: { state: 'AVAILABLE', days: 3, cap: 30, unit: 'request', used: 0, remaining: 30, endsAt: null },
  collegeAccess: false, subscriptionEndsAt: null, pricing: { model: 'MONTHLY', priceMinor: 2900, periodDays: 30 }, priceMinor: 2900, periodDays: 30 };

export async function mockTools(page: Page, override?: (route: Route, path: string) => Promise<boolean>) {
  await page.addInitScript(u => {
    localStorage.setItem('cdc_access_token', 'mock-token'); localStorage.setItem('cdc_user', JSON.stringify(u));
    localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: '2026-11-20T00:00:00Z' }));
  }, user);
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (await override?.(route, path)) return;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === '/api/auth/me') return json({ user });
    if (/\/digital-tools\/[^/]+\/access$/.test(path)) return json({ data: access });
    if (path === '/api/ai-agents/state') return json({ data: { hasAccess: true, source: 'NONE', accessSource: 'ADMIN' } });
    if (path === '/api/ai-agents/generate') return json({ data: { response: 'Generated business response.' } });
    if (path === '/api/ai/design-mentor') return json({ reply: 'Add a layer using the Layers panel.' });
    if (path === '/api/tts/voices') return json({ data: [
      { shortName: 'en-US-JennyNeural', locale: 'en-US', displayName: 'Jenny', localName: 'Jenny', gender: 'Female' },
      { shortName: 'ka-GE-EkaNeural', locale: 'ka-GE', displayName: 'Eka', localName: 'Eka', gender: 'Female' },
    ] });
    if (path === '/api/media-studio/transcribe') return json({ data: { transcript: 'Test transcript', notes: 'Test notes' } });
    if (path === '/api/coloring-pages/me') return json({ includedAccess: true, balance: 2, freeAvailable: false, packs: [], pages: [], limits: { topicMaxLength: 200, pagesPerHour: 10 } });
    if (path.startsWith('/api/site-content/')) return json({ data: null });
    return json({ data: [], count: 0, unreadCount: 0 });
  });
}
