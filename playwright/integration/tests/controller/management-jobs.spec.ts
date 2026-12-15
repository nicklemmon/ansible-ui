import {
  buildManagementJobSchedule,
  buildSystemJobTemplate,
  managementJobs,
  managementJobScheduleNames,
  type ControllerSchedule,
} from '../../support/factories/controller-schedules-notifiers';
import { expect, test } from '../../support/fixtures';
import { schedulesNotifiersCollections } from '../../support/handlers/controller-schedules-notifiers';
import type { MockDb } from '../../support/db';

const { controllerSchedules, controllerSystemJobTemplates } = schedulesNotifiersCollections;

const isRequest =
  (method: string, path: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === path;

function seedManagementJobs(mockDb: MockDb) {
  mockDb.seed(
    controllerSystemJobTemplates,
    Object.values(managementJobs).map(buildSystemJobTemplate)
  );
  mockDb.seed(
    controllerSchedules,
    (Object.keys(managementJobs) as (keyof typeof managementJobs)[]).map((key, index) =>
      buildManagementJobSchedule(key, { id: index + 1 })
    )
  );
}

const jobKeys = Object.keys(managementJobs) as (keyof typeof managementJobs)[];
/** Management jobs that keep data for a number of days, set in their schedules' extra data. */
const keepsDays = (key: keyof typeof managementJobs) => key !== 'cleanupSessions';

test.describe('Controller management jobs', () => {
  test('should list the management jobs', async ({ page, mockDb }) => {
    seedManagementJobs(mockDb);
    await page.goto('/execution/administration/management-jobs');

    await expect(page.getByRole('heading', { level: 1, name: 'Management Jobs' })).toBeVisible();
    for (const job of Object.values(managementJobs)) {
      await expect(page.getByRole('link', { name: job.name, exact: true })).toBeVisible();
    }
  });

  for (const key of jobKeys) {
    const job = managementJobs[key];

    test(`should show the generated schedule of ${job.name}`, async ({ page, mockDb }) => {
      seedManagementJobs(mockDb);
      await page.goto('/execution/administration/management-jobs');

      await page.getByRole('link', { name: job.name, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: job.name })).toBeVisible();
      await page.getByRole('tab', { name: 'Schedules' }).click();

      await expect(
        page.getByRole('link', { name: managementJobScheduleNames[key], exact: true })
      ).toBeVisible();
      for (const other of jobKeys.filter((otherKey) => otherKey !== key)) {
        if (managementJobScheduleNames[other] === job.name) continue;
        await expect(
          page.getByRole('link', { name: managementJobScheduleNames[other], exact: true })
        ).toBeHidden();
      }
    });

    test(`should create, edit and delete a schedule of ${job.name}`, async ({ page, mockDb }) => {
      seedManagementJobs(mockDb);
      await page.goto(`/execution/administration/management-jobs/${job.id}/schedules`);
      await expect(
        page.getByRole('link', { name: managementJobScheduleNames[key], exact: true })
      ).toBeVisible();

      await page.getByRole('link', { name: 'Create schedule' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Create Schedule' })).toBeVisible();
      await page.getByRole('textbox', { name: 'Schedule name' }).fill('Nightly cleanup');
      await page.getByRole('textbox', { name: 'Description' }).fill('description');
      const daysToKeep = page.getByLabel('Days of data to keep');
      if (keepsDays(key)) {
        await daysToKeep.fill('10');
      } else {
        await expect(page.getByRole('textbox', { name: 'Schedule name' })).toHaveValue(
          'Nightly cleanup'
        );
        await expect(daysToKeep).toBeHidden();
      }
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Save rule' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();

      const createRequest = page.waitForRequest(
        isRequest('POST', `/api/controller/v2/system_job_templates/${job.id}/schedules/`)
      );
      await page.getByRole('button', { name: 'Finish' }).click();
      const body = (await createRequest).postDataJSON() as Record<string, unknown>;
      expect(body).toMatchObject({
        name: 'Nightly cleanup',
        description: 'description',
        extra_data: keepsDays(key) ? { days: 10 } : {},
      });
      expect(body.rrule).toMatch(
        /^DTSTART(;TZID=[^:]+)?:\d{8}T\d{6}Z? RRULE:FREQ=YEARLY;INTERVAL=1$/
      );
      await expect(page.getByRole('heading', { level: 1, name: 'Nightly cleanup' })).toBeVisible();

      const created = mockDb
        .all<ControllerSchedule>(controllerSchedules)
        .find((schedule) => schedule.name === 'Nightly cleanup');
      expect(created).toMatchObject({ unified_job_template: job.id });

      await page.getByRole('tab', { name: 'Back to Schedules' }).click();
      const row = page.getByRole('row').filter({ hasText: 'Nightly cleanup' });
      await row.getByRole('link', { name: 'Edit schedule' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Edit Nightly cleanup' })
      ).toBeVisible();
      await page.getByRole('textbox', { name: 'Description' }).fill('edited description');
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      const editRequest = page.waitForRequest(
        isRequest('PATCH', `/api/controller/v2/schedules/${created!.id}/`)
      );
      await page.getByRole('button', { name: 'Finish' }).click();
      expect((await editRequest).postDataJSON()).toMatchObject({
        name: 'Nightly cleanup',
        description: 'edited description',
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Nightly cleanup' })).toBeVisible();
      expect(mockDb.get<ControllerSchedule>(controllerSchedules, created!.id)).toMatchObject({
        description: 'edited description',
      });

      await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
      await page.getByRole('menuitem', { name: 'Delete schedule' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
      await dialog.getByRole('button', { name: /^Delete schedule/ }).click();

      await expect(page.getByRole('heading', { level: 1, name: job.name })).toBeVisible();
      expect(mockDb.get(controllerSchedules, created!.id)).toBeUndefined();
    });
  }
});
