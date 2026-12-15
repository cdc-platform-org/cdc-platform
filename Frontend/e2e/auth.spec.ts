import { test, expect } from '@playwright/test';
import { loginViaUI, TEST_EMAIL, TEST_PASSWORD } from './fixtures/auth';

test.describe('User Authentication', () => {
  test('registers a new self-serve Student account and lands authenticated', async ({ page }) => {
    // Self-serve Student/Client signups are auto-approved (see backend's
    // routes/auth/) — a fresh registration should reach the home page ("/")
    // already logged in, no admin-approval interstitial and no page in between
    // (rules: src/utils/postAuthRedirect.ts).
    const uniqueEmail = `qa-e2e-register-${Date.now()}@cdc.test`;

    // register.tsx's 2-step role/account-type wizard was removed — every
    // visitor now lands directly on one unified Name/Email/Password/Phone
    // form (role defaults to Student server-side, see authSchemas.ts), so
    // there's no longer a "Learning & Career" / "Student" step to click
    // through before the form fields even exist in the DOM.
    await page.goto('/auth/register');

    await page.locator('#name').fill('QA Registration Test');
    await page.locator('#email').fill(uniqueEmail);
    await page.locator('#password').fill('RegisterTest123!');
    await page.locator('#phone').fill('+995555000111');
    await page.locator('form input[type="checkbox"]').check();
    await page.locator('button[type="submit"]').click();

    await expect(page).toHaveURL('/', { timeout: 15000 });
    // Authenticated header state — the guest-only login pill must be gone.
    await expect(page.locator('button[aria-label="Notifications"]')).toBeVisible();
  });

  test('logs in with valid seeded credentials', async ({ page }) => {
    await loginViaUI(page);
    // A normal login goes straight to the home page, no dashboard / catalog in between.
    await expect(page).toHaveURL('/');
    await expect(page.locator('button[aria-label="Notifications"]')).toBeVisible();
  });

  test('rejects invalid credentials with an error and stays on the login page', async ({ page }) => {
    await page.goto('/auth/login');
    await page.locator('#email').fill(TEST_EMAIL);
    await page.locator('#password').fill('definitely-the-wrong-password');
    await page.locator('button[type="submit"]').click();

    await expect(page.getByText(/ვერ მოხერხდა|failed|invalid/i)).toBeVisible({ timeout: 10000 });
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('the bare /login and /register URLs reach the real auth pages and keep ?redirect=', async ({ page }) => {
    // They used to be dead stub forms (no handler, no Google button); next.config.mjs now redirects them to /auth/*.
    await page.goto('/login?redirect=%2Fskill-test');
    await expect(page).toHaveURL(/\/auth\/login\?redirect=%2Fskill-test/);
    await page.goto('/register');
    await expect(page).toHaveURL(/\/auth\/register/);
  });

  test('logs out and returns to a guest header state', async ({ page }) => {
    await loginViaUI(page);
    await page.goto('/dashboard');

    // Desktop UserMenu dropdown → Log Out (see src/components/layout/UserMenu.tsx).
    await page.locator('nav button:has(> div.rounded-full)').first().click();
    await page.getByRole('menuitem', { name: /log out|გამოსვლა/i }).or(page.locator('button', { hasText: /log out|გამოსვლა/i })).first().click();

    await expect(page).toHaveURL('/');
    await expect(page.locator('button[aria-label="Notifications"]')).toHaveCount(0);
  });
});
