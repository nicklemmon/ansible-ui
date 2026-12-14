import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * Waits for a bulk action's progress dialog to open and then close.
 * `BulkActionDialog` closes itself a second after every item succeeds, so
 * tests must not click its Close (X) button: that races the auto-close (and
 * loses in slower browsers), and while items are still processing it cancels
 * them. Waiting for the dialog to open first matters: right after a wizard's
 * Finish, no dialog is open yet.
 */
export async function waitForBulkActionToClose(page: Page) {
  const progressDialog = page.getByRole('dialog').filter({ has: page.getByRole('progressbar') });
  await expect(progressDialog).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
