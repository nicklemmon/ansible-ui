import type { Page } from '@playwright/test';
import { waitForBulkActionToClose } from '../../support/dialogs';

export const inventoriesUrl = '/execution/infrastructure/inventories';

export const inventoryUrl = (id: number, type = 'inventory', tab = 'details') =>
  `${inventoriesUrl}/${type}/${id}/${tab}`;

/** Replaces the content of the form's only Monaco editor. */
export async function fillCodeEditor(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Editor content' }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

/** Waits for the next request with this method whose URL path is (or matches) `path`. */
export function apiRequest(page: Page, method: string, path: string | RegExp) {
  return page.waitForRequest((request) => {
    const pathname = new URL(request.url()).pathname;
    return (
      request.method() === method &&
      (typeof path === 'string' ? pathname === path : path.test(pathname))
    );
  });
}

/** Confirms the delete dialog and waits for it to close. */
export async function confirmDelete(page: Page, button: string | RegExp) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: button }).click();
  await waitForBulkActionToClose(page);
}
