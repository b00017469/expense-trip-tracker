import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const fixtures = {
  png: path.join(__dirname, '../db/fixtures/receipts/receipt-hotel.png'),
  pdf: path.join(__dirname, '../db/fixtures/receipts/receipt-taxi.pdf'),
};

export async function loginAs(page, email, password) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

export async function logout(page) {
  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.waitForURL('**/login');
  await page.getByRole('heading', { name: 'Вход' }).waitFor();
}
