import { expect, test } from '@playwright/test';

// Practice: names written on the countries, a marked clock, a miss costs nothing, and nothing is saved.
test('practice shows names, a clock marked Practice, and saves nothing', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
    localStorage.clear();
    localStorage.setItem('terrapin.mode', 'practice');
    localStorage.setItem('terrapin.globeStyle', 'cork'); // painted() counts cork fills
  });
  await page.goto('/');
  await expect(page.locator('#loader')).toHaveCount(0, { timeout: 60000 });
  await expect(page.locator('#start-modes button[data-mode="practice"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#btn-start').click();
  await expect(page.locator('#hud-timer')).toBeVisible();
  expect(
    await page.locator('#hud-timer').evaluate((el) => getComputedStyle(el, '::after').content),
  ).toBe('"Practice"');
  await expect(page.locator('#flag-name')).not.toBeEmpty();
  await page.evaluate(() => window.__terrapin.setView({ lon: 10, lat: 48, zoom: 2 }));
  await expect.poll(() => page.locator('.country-label:visible').count()).toBeGreaterThan(2);
  await page.evaluate(() => window.__terrapin.setView({ lon: -30, lat: 0, zoom: 1 }));
  await page.keyboard.press('Space'); // ocean: a miss
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().misses)).toBe(1);
  expect(await page.evaluate(() => window.__terrapin.state().penaltyMs)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('terrapin.stats'))).toBeNull();

  // Hints: on by default; after 10 s on one flag the target blinks into the paint count.
  const hints = page.locator('#btn-hints');
  await expect(hints).toHaveAttribute('aria-pressed', 'true');
  await page.clock.install();
  await page.evaluate(() => window.__terrapin.state());
  await hints.click(); // off, then on again re-arms from the flag's age
  await hints.click();
  await page.clock.fastForward(20000);
  let sawFill = false;
  for (let i = 0; i < 4 && !sawFill; i++) {
    await page.clock.fastForward(600);
    sawFill = (await page.evaluate(() => window.__terrapin.state().painted)) === 1;
  }
  expect(sawFill).toBe(true);
  await hints.click(); // off stops the blink and clears the fill
  await expect.poll(() => page.evaluate(() => window.__terrapin.state().painted)).toBe(0);
});
