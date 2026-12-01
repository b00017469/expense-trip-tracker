import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/client.js';
import { CURRENCIES, REPORT_STATUSES } from '../shared/index.js';
import { startTestServer } from './helpers/http.js';

const password = process.env.SEED_PASSWORD;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const hotelReceiptPath = path.join(__dirname, '../db/fixtures/receipts/receipt-hotel.png');

function receiptForm(fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, String(value));
  }
  const bytes = readFileSync(hotelReceiptPath);
  form.append('receipt', new Blob([bytes], { type: 'image/png' }), 'receipt-hotel.png');
  return form;
}

describe('expenses api', () => {
  let server;

  beforeAll(async () => {
    if (!password) {
      throw new Error('SEED_PASSWORD is required for expenses tests');
    }
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  async function createDraftReport(csrfToken) {
    const createResponse = await server.request('/api/trips', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        title: `Expense trip ${Date.now()}-${Math.random()}`,
        destination: 'London',
        startDate: '2025-11-10',
        endDate: '2025-11-14',
      }),
    });
    expect(createResponse.status).toBe(201);
    const body = await createResponse.json();
    return body.trip.report.id;
  }

  it('creates expense with receipt and lists it', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const reportId = await createDraftReport(csrfToken);

    const form = receiptForm({
      description: 'Hotel stay',
      amount: '240',
      currency: CURRENCIES.GBP,
      expenseDate: '2025-11-11',
    });

    const createExpense = await server.request(`/api/reports/${reportId}/expenses`, {
      method: 'POST',
      headers: {
        'x-csrf-token': csrfToken,
      },
      body: form,
    });
    expect(createExpense.status).toBe(201);
    const created = await createExpense.json();
    expect(created.expense.amountGbp).toBe(240);
    expect(created.expense.hasReceipt).toBe(true);

    const listResponse = await server.request(`/api/reports/${reportId}/expenses`);
    expect(listResponse.status).toBe(200);
    const listBody = await listResponse.json();
    expect(listBody.expenses).toHaveLength(1);
    expect(listBody.expenses[0].id).toBe(created.expense.id);
  });

  it('converts EUR using seeded rate', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const reportId = await createDraftReport(csrfToken);

    const form = receiptForm({
      description: 'Taxi',
      amount: '50',
      currency: CURRENCIES.EUR,
      expenseDate: '2025-11-10',
    });

    const response = await server.request(`/api/reports/${reportId}/expenses`, {
      method: 'POST',
      headers: {
        'x-csrf-token': csrfToken,
      },
      body: form,
    });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.expense.exchangeRate).toBe(0.86);
    expect(body.expense.amountGbp).toBe(43);
  });

  it('rejects unauthenticated create', async () => {
    const anon = await startTestServer();
    try {
      const csrfToken = await anon.getCsrfToken();
      const form = receiptForm({
        description: 'Hotel',
        amount: '10',
        currency: CURRENCIES.GBP,
        expenseDate: '2025-11-11',
      });
      const response = await anon.request(
        '/api/reports/00000000-0000-0000-0000-000000000001/expenses',
        {
          method: 'POST',
          headers: {
            'x-csrf-token': csrfToken,
          },
          body: form,
        },
      );
      expect(response.status).toBe(401);
    } finally {
      await anon.close();
    }
  });

  it('rejects create on submitted report', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const reportId = await createDraftReport(csrfToken);

    await sql`
      UPDATE expense_reports
      SET status = ${REPORT_STATUSES.SUBMITTED}, submitted_at = now()
      WHERE id = ${reportId}
    `;

    const form = receiptForm({
      description: 'Late expense',
      amount: '10',
      currency: CURRENCIES.GBP,
      expenseDate: '2025-11-11',
    });

    const response = await server.request(`/api/reports/${reportId}/expenses`, {
      method: 'POST',
      headers: {
        'x-csrf-token': csrfToken,
      },
      body: form,
    });
    expect(response.status).toBe(409);
  });

  it('patches and deletes expense', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const reportId = await createDraftReport(csrfToken);

    const createExpense = await server.request(`/api/reports/${reportId}/expenses`, {
      method: 'POST',
      headers: { 'x-csrf-token': csrfToken },
      body: receiptForm({
        description: 'Hotel',
        amount: '100',
        currency: CURRENCIES.GBP,
        expenseDate: '2025-11-11',
      }),
    });
    const created = await createExpense.json();
    const expenseId = created.expense.id;

    const patchForm = new FormData();
    patchForm.append('description', 'Hotel updated');
    patchForm.append('amount', '150');
    patchForm.append('currency', CURRENCIES.GBP);
    patchForm.append('expenseDate', '2025-11-12');

    const patchResponse = await server.request(
      `/api/reports/${reportId}/expenses/${expenseId}`,
      {
        method: 'PATCH',
        headers: { 'x-csrf-token': csrfToken },
        body: patchForm,
      },
    );
    expect(patchResponse.status).toBe(200);
    const patched = await patchResponse.json();
    expect(patched.expense.description).toBe('Hotel updated');
    expect(patched.expense.amount).toBe(150);
    expect(patched.expense.amountGbp).toBe(150);

    const deleteResponse = await server.request(
      `/api/reports/${reportId}/expenses/${expenseId}`,
      {
        method: 'DELETE',
        headers: { 'x-csrf-token': csrfToken },
      },
    );
    expect(deleteResponse.status).toBe(200);

    const listResponse = await server.request(`/api/reports/${reportId}/expenses`);
    const listBody = await listResponse.json();
    expect(listBody.expenses).toHaveLength(0);
  });

  it('allows accountant to download receipt', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const reportId = await createDraftReport(csrfToken);

    const createExpense = await server.request(`/api/reports/${reportId}/expenses`, {
      method: 'POST',
      headers: { 'x-csrf-token': csrfToken },
      body: receiptForm({
        description: 'Hotel',
        amount: '80',
        currency: CURRENCIES.GBP,
        expenseDate: '2025-11-11',
      }),
    });
    const created = await createExpense.json();
    const expenseId = created.expense.id;

    await server.request(`/api/reports/${reportId}/submit`, {
      method: 'POST',
      headers: { 'x-csrf-token': csrfToken },
    });

    const accountantServer = await startTestServer();
    try {
      await accountantServer.loginAs('accountant@example.com', password);
      const receiptResponse = await accountantServer.request(
        `/api/reports/${reportId}/expenses/${expenseId}/receipt`,
      );
      expect(receiptResponse.status).toBe(200);
      expect(receiptResponse.headers.get('content-type')).toContain('image/png');
    } finally {
      await accountantServer.close();
    }
  });
});
