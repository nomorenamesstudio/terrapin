import { expect, test } from '@playwright/test';

// Practice: names written on the countries, no timer, a miss costs nothing, and nothing is saved.
test('practice shows names, hides the timer and saves nothing', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
    localStorage.clear();
    localStorage.setItem('terrapin.mode', 'practice');
  });
  await page.goto('/');
  await expect(page.locator('#loader')).toHaveCount(0);
  await expect(page.locator('#start-modes button[data-mode="practice"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#btn-start').click();
  await expect(page.locator('#hud-timer')).toBeHidden();
  await expect(page.locator('#flag-name')).not.toBeEmpty();
  await page.evaluate(() => window.__terrapin.setView({ lon: 10, lat: 48, zoom: 2 }));
  await expect.poll(() => page.locator('.country-label:visible').count()).toBeGreaterThan(2);
  await page.evaluate(() => window.__terrapin.setView({ lon: -30, lat: 0, zoom: 1 }));
  await page.keyboard.press('Space'); // ocean: a miss
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().misses)).toBe(1);
  expect(await page.evaluate(() => window.__terrapin.state().penaltyMs)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('terrapin.stats'))).toBeNull();
});
