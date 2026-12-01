import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('reports workflow', () => {
  let server;

  beforeAll(async () => {
    if (!password) {
      throw new Error('SEED_PASSWORD is required for workflow tests');
    }
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  async function createTripWithExpense() {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const createTrip = await server.request('/api/trips', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        title: `Workflow trip ${Date.now()}-${Math.random()}`,
        destination: 'London',
        startDate: '2025-11-10',
        endDate: '2025-11-14',
      }),
    });
    expect(createTrip.status).toBe(201);
    const tripBody = await createTrip.json();
    const reportId = tripBody.trip.report.id;

    const expenseResponse = await server.request(`/api/reports/${reportId}/expenses`, {
      method: 'POST',
      headers: {
        'x-csrf-token': csrfToken,
      },
      body: receiptForm({
        description: 'Hotel',
        amount: '100',
        currency: CURRENCIES.GBP,
        expenseDate: '2025-11-11',
      }),
    });
    expect(expenseResponse.status).toBe(201);

    return { csrfToken, reportId };
  }

  it('runs full clarification cycle to approval', async () => {
    const { csrfToken: employeeCsrf, reportId } = await createTripWithExpense();

    const submitResponse = await server.request(`/api/reports/${reportId}/submit`, {
      method: 'POST',
      headers: { 'x-csrf-token': employeeCsrf },
    });
    expect(submitResponse.status).toBe(200);
    const submitted = await submitResponse.json();
    expect(submitted.report.status).toBe(REPORT_STATUSES.SUBMITTED);

    const { csrfToken: accountantCsrf } = await server.loginAs(
      'accountant@example.com',
      password,
    );

    const inbox = await server.request('/api/reports');
    expect(inbox.status).toBe(200);
    const inboxBody = await inbox.json();
    expect(inboxBody.reports.some((report) => report.id === reportId)).toBe(true);

    const clarify = await server.request(`/api/reports/${reportId}/request-clarification`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': accountantCsrf,
      },
      body: JSON.stringify({ body: 'Уточните сумму отеля' }),
    });
    expect(clarify.status).toBe(200);
    const clarified = await clarify.json();
    expect(clarified.report.status).toBe(REPORT_STATUSES.CLARIFICATION_REQUESTED);
    expect(clarified.comment.body).toBe('Уточните сумму отеля');

    const inboxAfterClarify = await server.request('/api/reports');
    expect(inboxAfterClarify.status).toBe(200);
    const inboxAfterClarifyBody = await inboxAfterClarify.json();
    expect(
      inboxAfterClarifyBody.reports.some(
        (report) =>
          report.id === reportId &&
          report.status === REPORT_STATUSES.CLARIFICATION_REQUESTED,
      ),
    ).toBe(true);

    const { csrfToken: employeeCsrf2 } = await server.loginAs('employee@example.com', password);
    const resubmit = await server.request(`/api/reports/${reportId}/submit`, {
      method: 'POST',
      headers: { 'x-csrf-token': employeeCsrf2 },
    });
    expect(resubmit.status).toBe(200);
    expect((await resubmit.json()).report.status).toBe(REPORT_STATUSES.SUBMITTED);

    const { csrfToken: accountantCsrf2 } = await server.loginAs(
      'accountant@example.com',
      password,
    );
    const approve = await server.request(`/api/reports/${reportId}/approve`, {
      method: 'POST',
      headers: { 'x-csrf-token': accountantCsrf2 },
    });
    expect(approve.status).toBe(200);
    expect((await approve.json()).report.status).toBe(REPORT_STATUSES.APPROVED);

    const detail = await server.request(`/api/reports/${reportId}`);
    expect(detail.status).toBe(200);
    const detailBody = await detail.json();
    expect(detailBody.report.totals.amountGbp).toBe(100);
    expect(detailBody.report.comments).toHaveLength(1);
  });

  it('rejects submit without expenses', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const createTrip = await server.request('/api/trips', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        title: `Empty trip ${Date.now()}`,
        destination: 'Minsk',
        startDate: '2025-12-01',
        endDate: '2025-12-02',
      }),
    });
    const tripBody = await createTrip.json();
    const reportId = tripBody.trip.report.id;

    const submit = await server.request(`/api/reports/${reportId}/submit`, {
      method: 'POST',
      headers: { 'x-csrf-token': csrfToken },
    });
    expect(submit.status).toBe(400);
  });

  it('rejects employee approve', async () => {
    const { csrfToken, reportId } = await createTripWithExpense();
    await server.request(`/api/reports/${reportId}/submit`, {
      method: 'POST',
      headers: { 'x-csrf-token': csrfToken },
    });

    const approve = await server.request(`/api/reports/${reportId}/approve`, {
      method: 'POST',
      headers: { 'x-csrf-token': csrfToken },
    });
    expect(approve.status).toBe(403);
  });

  it('deletes draft report and rejects delete of submitted', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const createTrip = await server.request('/api/trips', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        title: `Delete draft ${Date.now()}`,
        destination: 'London',
        startDate: '2025-11-10',
        endDate: '2025-11-14',
      }),
    });
    const draftId = (await createTrip.json()).trip.report.id;

    const deleteDraft = await server.request(`/api/reports/${draftId}`, {
      method: 'DELETE',
      headers: { 'x-csrf-token': csrfToken },
    });
    expect(deleteDraft.status).toBe(200);

    const getDeleted = await server.request(`/api/reports/${draftId}`);
    expect(getDeleted.status).toBe(404);

    const { csrfToken: csrf2, reportId } = await createTripWithExpense();
    await server.request(`/api/reports/${reportId}/submit`, {
      method: 'POST',
      headers: { 'x-csrf-token': csrf2 },
    });
    const deleteSubmitted = await server.request(`/api/reports/${reportId}`, {
      method: 'DELETE',
      headers: { 'x-csrf-token': csrf2 },
    });
    expect(deleteSubmitted.status).toBe(409);
  });
});
