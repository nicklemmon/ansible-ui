import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * Sets a PatternFly switch from the keyboard: its visual toggle covers the
 * input, so it cannot be clicked. A key press made while the page re-renders
 * can be lost, so this presses again until the switch shows `checked`.
 */
export async function setSwitch(page: Page, toggle: Locator, checked: boolean) {
  await expect(async () => {
    if ((await toggle.isChecked()) !== checked) {
      await toggle.focus();
      await page.keyboard.press('Space');
    }
    await expect(toggle).toBeChecked({ checked, timeout: 5000 });
  }).toPass();
}
