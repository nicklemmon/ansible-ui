import type { Page } from '@playwright/test';
import { buildJobTemplate, type ControllerJobTemplate } from '../../support/factories';
import {
  asJsonObject,
  buildSchedule,
  buildSystemJobTemplate,
  managementJobs,
  type ControllerSchedule,
} from '../../support/factories/controller-schedules-notifiers';
import { expect, test } from '../../support/fixtures';
import { schedulesNotifiersCollections } from '../../support/handlers/controller-schedules-notifiers';
import { collections } from '../../support/handlers/resources';
import type { MockDb } from '../../support/db';

const { controllerSchedules, controllerSystemJobTemplates, controllerSurveySpecs } =
  schedulesNotifiersCollections;

const isRequest =
  (method: string, path: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === path;
const getSchedule = (mockDb: MockDb, id: number) =>
  mockDb.get<ControllerSchedule>(controllerSchedules, id);

const templateSchedulesPath = '/api/controller/v2/job_templates/1/schedules/';

function seedTemplate(mockDb: MockDb, overrides: Partial<ControllerJobTemplate> = {}) {
  mockDb.seed(collections.controllerJobTemplates, [
    buildJobTemplate({ id: 1, name: 'Patch Linux Hosts', ...overrides }),
  ]);
}

/** A job template whose launch prompts for tags and variables, with a one-question survey. */
function seedTemplateWithPromptsAndSurvey(mockDb: MockDb) {
  seedTemplate(mockDb, {
    ask_tags_on_launch: true,
    ask_skip_tags_on_launch: true,
    ask_variables_on_launch: true,
    survey_enabled: true,
  });
  mockDb.seed(controllerSurveySpecs, [
    {
      id: 1,
      name: '',
      description: '',
      spec: [
        {
          question_name: 'Question 1',
          question_description: '',
          variable: 'Variable1',
          type: 'text',
          required: true,
          min: 0,
          max: 1024,
          default: '',
          choices: '',
          new_question: true,
        },
      ],
    },
  ]);
}

/** Opens the top-level create wizard and fills the details step for job template 1. */
async function startJobTemplateSchedule(page: Page, name: string, timezone?: string) {
  await page.goto('/execution/schedules');
  await page.getByRole('link', { name: 'Create schedule' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Create schedule' })).toBeVisible();
  await page.getByRole('button', { name: 'Select resource type' }).click();
  await page.getByRole('option', { name: 'Job template', exact: true }).click();
  await page.getByLabel('Job template').click();
  await page.getByRole('option', { name: 'Patch Linux Hosts' }).click();
  await page.getByRole('textbox', { name: 'Schedule name' }).fill(name);
  if (timezone) {
    await page.getByLabel('Time zone').click();
    await page.getByRole('option', { name: timezone, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Next' }).click();
}

async function chooseEnding(
  page: Page,
  ending: 'Count Stop after a number of runs' | 'Until Stop on a specific date'
) {
  await page.getByRole('button', { name: 'Schedule ending type' }).click();
  await page.getByRole('option', { name: ending }).click();
}

async function chooseFrequency(page: Page, from: string, to: string) {
  await page.getByRole('button', { name: from, exact: true }).click();
  await page.getByRole('option', { name: to, exact: true }).click();
}

/** Moves from the rules step past the exceptions step and finishes the wizard. */
async function finishFromRules(page: Page, method: 'POST' | 'PATCH', path: string) {
  await expect(page.getByRole('heading', { name: 'Schedule Rules' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  const request = page.waitForRequest(isRequest(method, path));
  await page.getByRole('button', { name: 'Finish' }).click();
  return (await request).postDataJSON() as Record<string, unknown> & { rrule: string };
}

async function openEditWizard(page: Page, mockDb: MockDb, schedule: Partial<ControllerSchedule>) {
  mockDb.seed(controllerSchedules, [
    buildSchedule({ id: 1, name: 'Nightly patching', ...schedule }),
  ]);
  await page.goto('/execution/schedules');
  await page.getByRole('link', { name: 'Nightly patching' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Nightly patching' })).toBeVisible();
  await page.getByRole('link', { name: 'Edit schedule' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Edit Nightly patching' })
  ).toBeVisible();
}

test.describe('Controller schedules create wizard', () => {
  // The wizard is the heaviest flow in the suite; under a full parallel run it
  // needs more than the default 30 s.
  test.describe.configure({ timeout: 60_000 });

  test('should create a job template schedule that ends after a count', async ({
    page,
    mockDb,
  }) => {
    seedTemplate(mockDb);
    await startJobTemplateSchedule(page, 'Nightly patching', 'Etc/Zulu');

    await chooseEnding(page, 'Count Stop after a number of runs');
    await page.getByLabel('Count').fill('17');
    await page.getByRole('button', { name: 'Save rule' }).click();
    const body = await finishFromRules(page, 'POST', templateSchedulesPath);

    expect(body).toMatchObject({ name: 'Nightly patching' });
    expect(body.rrule).toMatch(/^DTSTART;TZID=Etc\/Zulu:\d{8}T\d{6} RRULE:FREQ=YEARLY;.*COUNT=17/);
    await expect(page.getByRole('heading', { level: 1, name: 'Nightly patching' })).toBeVisible();
    await expect(page.getByText(/COUNT=17/).first()).toBeVisible();
    const [created] = mockDb.all<ControllerSchedule>(controllerSchedules);
    expect(created).toMatchObject({ name: 'Nightly patching', unified_job_template: 1 });
  });

  test('should create a job template schedule that ends on a date', async ({ page, mockDb }) => {
    seedTemplate(mockDb);
    await startJobTemplateSchedule(page, 'Nightly patching', 'Etc/Zulu');

    await chooseFrequency(page, 'Yearly', 'Minutely');
    await chooseEnding(page, 'Until Stop on a specific date');
    await page.getByRole('textbox', { name: 'Date picker' }).fill('2030-07-15');
    await page.getByRole('textbox', { name: 'Time picker' }).fill('11:59 PM');
    await page.getByRole('button', { name: 'Save rule' }).click();
    const body = await finishFromRules(page, 'POST', templateSchedulesPath);

    expect(body.rrule).toMatch(/RRULE:FREQ=MINUTELY;.*UNTIL=20300715T235900Z/);
    await expect(page.getByRole('heading', { level: 1, name: 'Nightly patching' })).toBeVisible();
  });

  // AAP-77222: the UNTIL time was saved as midnight instead of the chosen time.
  test('should keep the UNTIL time of an hourly schedule in a non-UTC time zone', async ({
    page,
    mockDb,
  }) => {
    seedTemplate(mockDb);
    await startJobTemplateSchedule(page, 'Hourly patching', 'America/New_York');

    await chooseFrequency(page, 'Yearly', 'Hourly');
    await chooseEnding(page, 'Until Stop on a specific date');
    await page.getByRole('textbox', { name: 'Date picker' }).fill('2030-07-15');
    await page.getByRole('textbox', { name: 'Time picker' }).fill('3:00 PM');
    await page.getByRole('button', { name: 'Save rule' }).click();
    const body = await finishFromRules(page, 'POST', templateSchedulesPath);

    // 3:00 PM in New York in July is 19:00 UTC.
    expect(body.rrule).toMatch(/RRULE:FREQ=HOURLY;.*UNTIL=20300715T190000Z/);
    await expect(page.getByRole('heading', { level: 1, name: 'Hourly patching' })).toBeVisible();
    await expect(page.getByText(/UNTIL=20300715T190000Z/).first()).toBeVisible();
  });

  test('should preview occurrences only up to the UNTIL time', async ({ page, mockDb }) => {
    seedTemplate(mockDb);
    await page.goto('/execution/schedules');
    await page.getByRole('link', { name: 'Create schedule' }).click();
    await page.getByRole('button', { name: 'Select resource type' }).click();
    await page.getByRole('option', { name: 'Job template', exact: true }).click();
    await page.getByLabel('Job template').click();
    await page.getByRole('option', { name: 'Patch Linux Hosts' }).click();
    await page.getByRole('textbox', { name: 'Schedule name' }).fill('Hourly patching');
    await page.getByLabel('Time zone').click();
    await page.getByRole('option', { name: 'America/New_York', exact: true }).click();
    await page.getByRole('textbox', { name: 'Date picker' }).fill('2030-01-15');
    await page.getByRole('textbox', { name: 'Time picker' }).fill('1:00 PM');
    await page.getByRole('button', { name: 'Next' }).click();

    await chooseFrequency(page, 'Yearly', 'Hourly');
    await chooseEnding(page, 'Until Stop on a specific date');
    await page.getByRole('textbox', { name: 'Date picker' }).fill('2030-01-15');
    await page.getByRole('textbox', { name: 'Time picker' }).fill('4:00 PM');
    const previewRequest = page.waitForRequest(
      isRequest('POST', '/api/controller/v2/schedules/preview/')
    );
    await page.getByRole('button', { name: 'Save rule' }).click();

    // The preview asks for runs from 1:00 PM to 4:00 PM New York time (18:00 to 21:00 UTC).
    const { rrule } = (await previewRequest).postDataJSON() as { rrule: string };
    expect(rrule).toMatch(
      /^DTSTART;TZID=America\/New_York:20300115T130000\sRRULE:FREQ=HOURLY;.*UNTIL=20300115T210000Z$/
    );
  });

  test('should create a schedule with prompts, a survey answer and an exception', async ({
    page,
    mockDb,
  }) => {
    seedTemplateWithPromptsAndSurvey(mockDb);
    await startJobTemplateSchedule(page, 'Nightly patching', 'America/Mexico_City');

    await page.getByPlaceholder('Select or create job tags').fill('e2e_test_tag');
    await page.getByRole('option', { name: 'Create "e2e_test_tag"' }).click();
    await page.getByPlaceholder('Select or create skip tags').fill('e2e_skip_tag');
    await page.getByRole('option', { name: 'Create "e2e_skip_tag"' }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByLabel('Question 1').fill('Variable1');
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByRole('heading', { name: 'Schedule Rules' })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();

    await expect(page.getByRole('heading', { name: 'Schedule Exceptions' })).toBeVisible();
    await page.getByRole('button', { name: 'Create exception' }).click();
    await chooseFrequency(page, 'Yearly', 'Weekly');
    await page.getByLabel('Interval').fill('200');
    await page.getByRole('button', { name: 'Save exception' }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    const createRequest = page.waitForRequest(isRequest('POST', templateSchedulesPath));
    await page.getByRole('button', { name: 'Finish' }).click();
    const body = (await createRequest).postDataJSON() as Record<string, unknown> & {
      rrule: string;
    };
    expect(body).toMatchObject({
      name: 'Nightly patching',
      job_tags: 'e2e_test_tag',
      skip_tags: 'e2e_skip_tag',
      extra_data: { Variable1: 'Variable1' },
    });
    expect(body.rrule).toMatch(
      /^DTSTART;TZID=America\/Mexico_City:\d{8}T\d{6} RRULE:FREQ=YEARLY;INTERVAL=1 EXRULE:FREQ=WEEKLY;INTERVAL=200/
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Nightly patching' })).toBeVisible();
    await expect(page.getByText('e2e_test_tag')).toBeVisible();
    await expect(page.getByText('e2e_skip_tag')).toBeVisible();
  });

  test('should create a management job schedule with days of data to keep', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(
      controllerSystemJobTemplates,
      Object.values(managementJobs).map(buildSystemJobTemplate)
    );
    await page.goto('/execution/schedules');
    await page.getByRole('link', { name: 'Create schedule' }).click();
    await page.getByRole('button', { name: 'Select resource type' }).click();
    await page.getByRole('option', { name: 'Management job template' }).click();
    await page.getByLabel('Management job template').click();
    await page.getByRole('option', { name: 'Cleanup Activity Stream' }).click();

    await page.getByRole('textbox', { name: 'Schedule name' }).fill('Weekly cleanup');
    await page.getByLabel('Days of data to keep').fill('33');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Save rule' }).click();
    const { cleanupActivityStream } = managementJobs;
    const body = await finishFromRules(
      page,
      'POST',
      `/api/controller/v2/system_job_templates/${cleanupActivityStream.id}/schedules/`
    );

    expect(body).toMatchObject({ name: 'Weekly cleanup', extra_data: { days: 33 } });
    await expect(page.getByRole('heading', { level: 1, name: 'Weekly cleanup' })).toBeVisible();
    await expect(page.getByRole('definition').filter({ hasText: /^33$/ })).toBeVisible();
  });
});

test.describe('Controller schedules edit wizard', () => {
  test('should edit the rule of an existing schedule', async ({ page, mockDb }) => {
    seedTemplate(mockDb);
    await openEditWizard(page, mockDb, {});
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('button', { name: 'Edit rule' }).click();
    await page.getByRole('button', { name: 'Minutes of the hour' }).click();
    await page.getByRole('checkbox', { name: '0', exact: true }).check();
    await page.getByRole('button', { name: 'Update rule' }).click();
    await expect(page.getByText(/BYMINUTE=0/)).toBeVisible();

    await page.getByRole('button', { name: 'Edit rule' }).click();
    await page.getByRole('button', { name: 'Minutes of the hour' }).click();
    await page.getByRole('checkbox', { name: '1', exact: true }).check();
    await page.getByRole('checkbox', { name: '2', exact: true }).check();
    await page.getByRole('button', { name: 'Select start day' }).click();
    await page.getByRole('option', { name: 'Friday' }).click();
    await page.getByRole('button', { name: 'Update rule' }).click();
    await expect(page.getByText(/WKST=FR;BYMINUTE=0,1,2/)).toBeVisible();

    const body = await finishFromRules(page, 'PATCH', '/api/controller/v2/schedules/1/');
    expect(body).toMatchObject({ name: 'Nightly patching', unified_job_template: 1 });
    expect(body.rrule).toMatch(/RRULE:FREQ=DAILY;.*WKST=FR;BYMINUTE=0,1,2/);
    await expect(page.getByRole('heading', { level: 1, name: 'Nightly patching' })).toBeVisible();
    expect(getSchedule(mockDb, 1)?.rrule).toBe(body.rrule);
  });

  test('should add a rule and then remove it', async ({ page, mockDb }) => {
    seedTemplate(mockDb);
    await openEditWizard(page, mockDb, {});
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('button', { name: 'Add rule' }).click();
    await chooseFrequency(page, 'Yearly', 'Weekly');
    await page.getByRole('button', { name: 'Save rule' }).click();
    const added = await finishFromRules(page, 'PATCH', '/api/controller/v2/schedules/1/');
    expect(added.rrule).toMatch(
      /^DTSTART;TZID=America\/New_York:20250120T100000 RRULE:FREQ=DAILY;INTERVAL=1 RRULE:FREQ=WEEKLY;INTERVAL=1$/
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Nightly patching' })).toBeVisible();

    await page.getByRole('link', { name: 'Edit schedule' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    const weeklyRule = page.getByRole('row').filter({ hasText: 'FREQ=WEEKLY' });
    await weeklyRule.getByRole('button', { name: 'Delete rule' }).click();
    await expect(weeklyRule).toBeHidden();
    const removed = await finishFromRules(page, 'PATCH', '/api/controller/v2/schedules/1/');
    expect(removed.rrule).toBe(
      'DTSTART;TZID=America/New_York:20250120T100000 RRULE:FREQ=DAILY;INTERVAL=1'
    );
    // The request resolves before the mock stores the update.
    await expect.poll(() => getSchedule(mockDb, 1)?.rrule).toBe(removed.rrule);
  });

  test('should load the survey answers of a schedule', async ({ page, mockDb }) => {
    seedTemplateWithPromptsAndSurvey(mockDb);
    await openEditWizard(page, mockDb, {
      job_tags: 'test_tag',
      extra_data: asJsonObject({ Variable1: 'TestSurveyValue123' }),
    });

    await expect(page.getByRole('button', { name: 'Survey' })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Job tags')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();

    await expect(page.getByLabel('Question 1')).toHaveValue('TestSurveyValue123');
  });
});

test.describe('Controller schedules list', () => {
  test('should disable and enable a schedule from its details page', async ({ page, mockDb }) => {
    seedTemplate(mockDb);
    mockDb.seed(controllerSchedules, [buildSchedule({ id: 1, name: 'Nightly patching' })]);
    await page.goto('/execution/schedules');
    await page.getByRole('link', { name: 'Nightly patching' }).click();

    const toggle = page.getByRole('switch', { name: /Click to (enable|disable) schedule/ });
    await expect(toggle).toBeChecked();
    // The switch's visual toggle covers its input, so it is toggled from the keyboard.
    let patchRequest = page.waitForRequest(isRequest('PATCH', '/api/controller/v2/schedules/1/'));
    await toggle.focus();
    await page.keyboard.press('Space');
    expect((await patchRequest).postDataJSON()).toEqual({ enabled: false });
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => getSchedule(mockDb, 1)?.enabled).toBe(false);

    patchRequest = page.waitForRequest(isRequest('PATCH', '/api/controller/v2/schedules/1/'));
    await toggle.focus();
    await page.keyboard.press('Space');
    expect((await patchRequest).postDataJSON()).toEqual({ enabled: true });
    await expect(toggle).toBeChecked();
    await expect.poll(() => getSchedule(mockDb, 1)?.enabled).toBe(true);
  });

  test('should bulk delete selected schedules', async ({ page, mockDb }) => {
    seedTemplate(mockDb);
    mockDb.seed(controllerSchedules, [
      buildSchedule({ id: 1, name: 'Keep me' }),
      buildSchedule({ id: 2, name: 'Obsolete A' }),
      buildSchedule({ id: 3, name: 'Obsolete B' }),
    ]);
    await page.goto('/execution/schedules');

    for (const name of ['Obsolete A', 'Obsolete B']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete schedules' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete schedule', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Obsolete A' })).toBeHidden();
    expect(mockDb.all<ControllerSchedule>(controllerSchedules).map((s) => s.name)).toEqual([
      'Keep me',
    ]);
  });
});
