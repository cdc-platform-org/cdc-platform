/**
 * The "Audio & Karaoke Studio" card on the My Tools page, in every site language: it is there under a "free tools" heading with
 * the name and the open button in that language (Turkish, Armenian and Azerbaijani included, which the page's own dictionary
 * does not cover), and the button opens the studio.
 */
import { expect, test } from '@playwright/test';
import { mockTools } from './fixtures';

const EXPECTED: Record<string, { section: string; title: string; open: string }> = {
  ka: { section: 'უფასო ხელსაწყოები', title: 'აუდიო და კარაოკე სტუდია', open: 'გახსნა' },
  en: { section: 'Free tools', title: 'Audio & Karaoke Studio', open: 'Open' },
  de: { section: 'Kostenlose Tools', title: 'Audio- & Karaoke-Studio', open: 'Öffnen' },
  es: { section: 'Herramientas gratuitas', title: 'Estudio de audio y karaoke', open: 'Abrir' },
  fr: { section: 'Outils gratuits', title: 'Studio audio et karaoké', open: 'Ouvrir' },
  uk: { section: 'Безкоштовні інструменти', title: 'Аудіо- та караоке-студія', open: 'Відкрити' },
  tr: { section: 'Ücretsiz araçlar', title: 'Ses ve Karaoke Stüdyosu', open: 'Aç' },
  hy: { section: 'Անվճար գործիքներ', title: 'Աուդիո և կարաոկե ստուդիա', open: 'Բացել' },
  az: { section: 'Pulsuz alətlər', title: 'Audio və Karaoke Studiyası', open: 'Aç' },
};

test.describe('My Tools: Audio & Karaoke Studio card', () => {
  test.beforeEach(async ({ page }) => { await mockTools(page); });

  for (const [locale, copy] of Object.entries(EXPECTED)) {
    test(`is there in ${locale}`, async ({ page }) => {
      await page.goto(`/${locale}/dashboard/tools`);
      await expect(page.getByRole('heading', { name: copy.section })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('heading', { name: copy.title })).toBeVisible();
      const open = page.locator('a[href$="/dashboard/tools/audio-studio"]', { hasText: copy.open });
      await expect(open).toBeVisible();
    });
  }

  test('the button opens the studio', async ({ page }) => {
    await page.goto('/en/dashboard/tools');
    await page.locator('a[href$="/dashboard/tools/audio-studio"]', { hasText: 'Open' }).click();
    await expect(page).toHaveURL(/\/dashboard\/tools\/audio-studio$/u);
    await expect(page.getByTestId('file-input')).toBeAttached({ timeout: 30_000 });
  });
});
