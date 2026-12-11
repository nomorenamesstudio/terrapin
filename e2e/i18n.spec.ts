import { expect, test, type Page } from '@playwright/test';

// Pseudo-locale smoke test: every translated string is wrapped in ⟦…⟧, so any copy
// that never reached t() shows up as bare English. Brand, studio credit, version,
// numbers and country labels are deliberately not translated.

const IGNORE =
  '.credit, #start-title, .country-label, #flag-name, [data-country-label], [data-native-language], .sr-only';

async function visibleTextAudit(page: Page): Promise<{ wrapped: number; unwrapped: string[] }> {
  return page.evaluate((ignore) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const unwrapped: string[] = [];
    let wrapped = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? '').trim();
      if (!text) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest(ignore)) continue;
      if (!parent.checkVisibility()) continue;
      // Numbers, times and pure punctuation are not translated.
      if (/^[\s\d:.,/·+()%—–-]+$/.test(text)) continue;
      if (text.includes('\u27e6') && text.includes('\u27e7')) wrapped += 1;
      else unwrapped.push(text);
    }
    return { wrapped, unwrapped };
  }, IGNORE);
}

async function expectAllWrapped(page: Page, screen: string): Promise<void> {
  const { wrapped, unwrapped } = await visibleTextAudit(page);
  expect(unwrapped, `${screen} has unextracted copy`).toEqual([]);
  expect(wrapped, `${screen} shows no translated copy`).toBeGreaterThan(0);
}

async function loadTestBuild(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__terrapinCountMs = 0;
    localStorage.clear();
  });
  await page.goto('/?lang=xx&debug&seed=e2e-i18n&level=easy');
  await expect(page.locator('#loader')).toHaveCount(0, { timeout: 60000 });
}

test('the pseudo-locale wraps every visible string in start, settings, stats, HUD and end', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadTestBuild(page);

  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#start-title')).toHaveText('Terrapin');
  await expectAllWrapped(page, 'start screen');

  await page.locator('#btn-settings').click();
  await expect(page.locator('#settings-screen')).toBeVisible();
  await expectAllWrapped(page, 'settings screen');
  await page.locator('#btn-settings-back').click();

  await page.locator('#btn-stats').click();
  await expect(page.locator('#stats-screen')).toBeVisible();
  await expect(page.locator('#stats-chart')).toContainText('\u27e6No');
  await expectAllWrapped(page, 'stats screen');
  await page.locator('#btn-stats-back').click();

  await page.locator('#btn-start').click();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#countdown')).toHaveText('');
  // A miss puts a real translated sentence on screen: the HUD is otherwise numbers.
  await page.evaluate(() => window.__terrapin.setView({ lon: -30, lat: 0, zoom: 1 }));
  await page.keyboard.press('Space');
  await expect(page.locator('#status')).toContainText('Miss');
  await expectAllWrapped(page, 'game HUD');

  await page.locator('#btn-debug-end').click();
  await expect(page.locator('#end-screen')).toBeVisible();
  await expectAllWrapped(page, 'end screen');
});

test('switching language in Settings to Deutsch translates the start screen and survives reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0, { timeout: 60000 });
  await expect(page.locator('#btn-start')).toHaveText('Start');

  await page.locator('#btn-settings').click();
  await page.locator('#settings-screen').getByRole('button', { name: 'Deutsch' }).click();
  await expect(page.locator('#loader')).toHaveCount(0, { timeout: 60000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('#btn-start')).toHaveText('Los');
  await expect(page.locator('#start-modes [data-mode="speedrun"]')).toContainText('Zeit');

  await page.reload();
  await expect(page.locator('#loader')).toHaveCount(0, { timeout: 60000 });
  await expect(page.locator('#btn-start')).toHaveText('Los');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  expect(await page.evaluate(() => localStorage.getItem('terrapin.lang'))).toBe('de');

  await page.locator('#btn-settings').click();
  await expect(
    page.locator('#settings-screen').getByRole('button', { name: 'Deutsch' }),
  ).toHaveAttribute('aria-pressed', 'true');
});
