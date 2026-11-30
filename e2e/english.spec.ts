// English version (T33): a new English-speaking device plays in English with narration and lip-sync,
// and a parent can switch the device to Russian without losing the player.
import { expect, test } from '@playwright/test';
import { Player } from './player.js';

test.use({ locale: 'en-GB' });

test('an English device plays in English; the parent corner switches it to Russian', async ({
  page,
  browserName,
}) => {
  test.setTimeout(120_000);
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Fluffy Bureau');
  const player = new Player(page);
  await player.createProfile();
  await player.activate(player.key('cutscene-skip'));
  await expect(page.locator('.game.run')).not.toHaveAttribute('data-step', 'cutscene', {
    timeout: 30_000,
  });
  // Watsony speaks the first line in English; her mouth follows the English cue track.
  await expect
    .poll(() => page.locator('.stage-live').getAttribute('data-speech'), {
      timeout: 20_000,
      intervals: [100],
    })
    .toBe(browserName === 'webkit' ? 'unheard' : 'cues:synchronized');
  expect(await page.locator('#app').innerText()).not.toMatch(/[а-яё]/i);

  await player.activate(player.key('hud-pause'));
  await player.activate(player.key('p-menu'));
  await player.activate(player.key('parent-entry'));
  await player.key('gate-hold').hover();
  await page.mouse.down();
  await page.waitForTimeout(3300);
  await page.mouse.up();
  const question = await page.locator('label[for="gate-answer"]').innerText();
  const [, a, b] = /(\d+) × (\d+)/.exec(question)!;
  await page.locator('#gate-answer').fill(String(Number(a) * Number(b)));
  await player.activate(player.key('gate-ok'));
  await expect(player.key('pc-lang-en')).toHaveAttribute('aria-pressed', 'true');
  await player.key('pc-lang-ru').click();

  await expect(page.locator('html')).toHaveAttribute('lang', 'ru', { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Пушистое бюро');
  await expect(player.key('profile-new')).toBeVisible();
  await expect(page.locator('#app')).toContainText('Стажёр');
});
