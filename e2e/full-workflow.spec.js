import { expect, test } from '@playwright/test';
import { fixtures, loginAs, logout } from './helpers.js';

const password = process.env.SEED_PASSWORD;
const tripTitle = `E2E командировка ${Date.now()}`;

test.describe.configure({ mode: 'serial' });

test('full expense report workflow', async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(!password, 'SEED_PASSWORD is required');

  await loginAs(page, 'employee@example.com', password);
  await expect(page.getByRole('heading', { name: 'Мои командировки' })).toBeVisible();

  await page.getByRole('link', { name: 'Новая командировка' }).click();
  await page.getByLabel('Название').fill(tripTitle);
  await page.getByLabel('Направление').fill('Минск / Варшава');
  await page.getByLabel('Начало').fill('2025-11-10');
  await page.getByLabel('Конец').fill('2025-11-14');
  await page.getByRole('button', { name: 'Создать' }).click();

  await expect(page.getByRole('heading', { name: tripTitle })).toBeVisible();

  await page.getByLabel('Описание').fill('Отель BYN');
  await page.getByLabel('Сумма').fill('100');
  await page.getByLabel('Валюта').selectOption('BYN');
  await page.getByLabel('Дата').fill('2025-11-11');
  await page.getByLabel(/Чек/).setInputFiles(fixtures.pdf);
  await page.getByRole('button', { name: 'Добавить' }).click();
  await expect(page.getByText('Расход добавлен')).toBeVisible();

  await page.getByLabel('Описание').fill('Такси EUR');
  await page.getByLabel('Сумма').fill('50');
  await page.getByLabel('Валюта').selectOption('EUR');
  await page.getByLabel('Дата').fill('2025-11-12');
  await page.getByLabel(/Чек/).setInputFiles(fixtures.png);
  await page.getByRole('button', { name: 'Добавить' }).click();
  await expect(page.getByText('Расход добавлен')).toBeVisible();

  await expect(page.getByText('67.00').first()).toBeVisible();
  await expect(page.getByText('BYN: 100.00')).toBeVisible();
  await expect(page.getByText('EUR: 50.00')).toBeVisible();

  await page.getByRole('button', { name: 'Отправить отчёт' }).click();
  await expect(page.getByText('Статус:').locator('..')).toContainText('На проверке');

  const reportUrl = page.url();

  await logout(page);
  await loginAs(page, 'accountant@example.com', password);
  await expect(page.getByRole('heading', { name: /Отчёты:/ })).toBeVisible();
  await page.getByRole('link', { name: tripTitle }).click();
  await expect(page.getByRole('heading', { name: tripTitle })).toBeVisible();

  const receiptLinks = page.getByRole('link', { name: 'Открыть' });
  await expect(receiptLinks).toHaveCount(2);
  const receiptHrefs = await receiptLinks.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href')),
  );
  for (const href of receiptHrefs) {
    expect(href).toContain('/receipt');
    const response = await page.request.get(href);
    expect(response.ok()).toBeTruthy();
    const contentType = response.headers()['content-type'] || '';
    expect(
      contentType.includes('application/pdf') || contentType.includes('image/png'),
    ).toBeTruthy();
  }

  await page.getByLabel('Замечание').fill('Нечеткое фото чека');
  await page.getByRole('button', { name: 'Запросить уточнение' }).click();
  await expect(page.getByText('Статус:').locator('..')).toContainText('Нужны уточнения');
  await expect(page.getByText('Нечеткое фото чека')).toBeVisible();

  await logout(page);
  await loginAs(page, 'employee@example.com', password);
  await expect(page.getByRole('heading', { name: 'Мои командировки' })).toBeVisible();
  await page.goto(reportUrl);
  await expect(page.getByRole('heading', { name: tripTitle })).toBeVisible();
  await expect(page.getByText('Нечеткое фото чека')).toBeVisible();

  const taxiRow = page.locator('tr', { hasText: 'Такси EUR' });
  await taxiRow.getByRole('button', { name: 'Изменить' }).click();
  await expect(page.getByRole('heading', { name: 'Изменить расход' })).toBeVisible();
  await page.getByLabel(/Чек/).setInputFiles(fixtures.png);
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Расход обновлён')).toBeVisible();

  await page.getByRole('button', { name: 'Отправить повторно' }).click();
  await expect(page.getByText('Статус:').locator('..')).toContainText('На проверке');

  await logout(page);
  await loginAs(page, 'accountant@example.com', password);
  await page.getByRole('link', { name: tripTitle }).click();
  await expect(page.getByText('Статус:').locator('..')).toContainText('На проверке');
  await page.getByRole('button', { name: 'Утвердить' }).click();
  await expect(page.getByText('Статус:').locator('..')).toContainText('Утверждён');
});
