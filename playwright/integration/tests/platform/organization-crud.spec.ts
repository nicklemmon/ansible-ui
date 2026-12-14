import { HttpResponse, http } from 'msw';
import type { MockDb } from '../../support/db';
import { buildControllerOrganization, buildGatewayOrganization } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';
import { waitForBulkActionToClose } from '../../support/dialogs';

const listUrl = '/access/organizations';

/** A gateway organization with its synced Controller twin. */
function seedOrganization(
  mockDb: MockDb,
  id: number,
  name: string,
  opaQueryPath: string | null = null
) {
  const gateway = buildGatewayOrganization({ id, name });
  mockDb.seed(collections.gatewayOrganizations, [
    ...mockDb.all(collections.gatewayOrganizations),
    gateway,
  ]);
  mockDb.seed(collections.controllerOrganizations, [
    ...mockDb.all(collections.controllerOrganizations),
    buildControllerOrganization({
      id: 100 + id,
      name,
      opa_query_path: opaQueryPath,
      summary_fields: {
        user_capabilities: { edit: true, delete: true },
        resource: gateway.summary_fields.resource,
      },
    } as never),
  ]);
}

const names = (mockDb: MockDb, collection: string) =>
  mockDb.all<{ id: number; name: string }>(collection).map((item) => item.name);

// Forms return to pages without revalidating them; see
// `tests/controller/access-management.spec.ts`.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform organization create, edit, and delete', () => {
  test('should create an organization with policy enforcement', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/create`);
    await page.getByRole('textbox', { name: 'Name' }).fill('Research');
    await page.getByRole('textbox', { name: 'Policy enforcement' }).fill('test/test');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('policy-enforcement')).toContainText('test/test');
    await expect(
      page.getByRole('heading', {
        name: 'Info alert: New organizations can take up to 15 minutes to propagate across the system.',
      })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Finish' }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Research');
    await expect(page.getByTestId('policy-enforcement')).toContainText('test/test');
    expect(mockDb.all(collections.controllerOrganizations)).toEqual([
      expect.objectContaining({ name: 'Research', opa_query_path: 'test/test' }),
    ]);
  });

  test('should edit the name and policy enforcement', async ({ page, mockDb }) => {
    seedOrganization(mockDb, 1, 'Research', 'test/test');
    await page.goto(`${listUrl}/1/details`);
    await expect(page.getByTestId('policy-enforcement')).toContainText('test/test');
    await page.getByRole('button', { name: 'Edit organization' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Research labs');
    await page.getByRole('textbox', { name: 'Policy enforcement' }).fill('test/test-edit');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('dl')).toContainText('test/test-edit');
    await page.getByRole('button', { name: 'Finish' }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Research labs');
    await expect(page.getByTestId('policy-enforcement')).toContainText('test/test-edit');
    expect(names(mockDb, collections.gatewayOrganizations)).toEqual(['Research labs']);
    expect(mockDb.all(collections.controllerOrganizations)).toEqual([
      expect.objectContaining({ name: 'Research labs', opa_query_path: 'test/test-edit' }),
    ]);
  });

  test('should delete an organization from its details page', async ({ page, mockDb }) => {
    seedOrganization(mockDb, 1, 'Research');
    await page.goto(`${listUrl}/1/details`);
    await page.getByTestId('actions-dropdown').click();
    await page.getByRole('menuitem', { name: 'Delete organization' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete organization' }).click();
    await expect(page).toHaveURL(/\/access\/organizations/);
    expect(names(mockDb, collections.gatewayOrganizations)).toEqual([]);
    expect(names(mockDb, collections.controllerOrganizations)).toEqual([]);
  });

  test('should bulk delete organizations from the toolbar', async ({ page, mockDb }) => {
    seedOrganization(mockDb, 1, 'Research');
    seedOrganization(mockDb, 2, 'Operations');
    seedOrganization(mockDb, 3, 'Finance');
    await page.goto(listUrl);
    for (const id of [1, 2]) {
      await page.getByTestId(`row-id-${id}`).getByRole('checkbox').check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: /Delete .*organizations/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: /Delete organizations/ }).click();
    await waitForBulkActionToClose(page);
    expect(names(mockDb, collections.gatewayOrganizations)).toEqual(['Finance']);
  });
});

/**
 * OPTIONS for organizations with the name pattern both services enforce. The
 * wizard merges Controller's POST fields over the gateway's, so both answer.
 */
const organizationOptionsResponse = () =>
  HttpResponse.json({
    actions: {
      POST: {
        name: {
          type: 'string',
          required: true,
          label: 'Name',
          max_length: 512,
          pattern: '^[^<>{}]*$',
          pattern_description: 'Name must not contain angle brackets or braces.',
        },
        description: { type: 'string', required: false, label: 'Description' },
      },
    },
  });

const organizationOptions = http.options(
  /\/api\/(gateway\/v1|controller\/v2)\/organizations\/$/,
  organizationOptionsResponse
);

test.describe('Platform organization OPTIONS-driven validation', () => {
  test.use({ handlers: [organizationOptions] });

  test('should block the wizard on a name that fails the pattern', async ({ page }) => {
    await page.goto(`${listUrl}/create`);
    const name = page.getByPlaceholder('Enter organization name');
    await name.fill('<script>alert(1)</script>');
    await name.blur();
    await expect(page.getByText('Name must not contain angle brackets or braces.')).toBeVisible();
    await page.getByRole('button').filter({ hasText: /^Next/ }).click();
    await expect(page.getByRole('heading', { name: 'Organization details' })).toBeVisible();
  });

  test('should accept a name that matches the pattern', async ({ page }) => {
    await page.goto(`${listUrl}/create`);
    const name = page.getByPlaceholder('Enter organization name');
    await name.fill('Valid-Resource-01');
    await name.blur();
    await expect(page.getByText('Name must not contain angle brackets or braces.')).toBeHidden();
    await page.getByRole('button').filter({ hasText: /^Next/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Review' })).toBeVisible();
  });
});
