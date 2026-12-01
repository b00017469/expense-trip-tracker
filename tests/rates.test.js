import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CURRENCIES } from '../shared/index.js';
import { startTestServer } from './helpers/http.js';

const password = process.env.SEED_PASSWORD;

describe('rates api', () => {
  let server;

  beforeAll(async () => {
    if (!password) {
      throw new Error('SEED_PASSWORD is required for rates tests');
    }
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('allows accountant to create, update and delete rate', async () => {
    const { csrfToken } = await server.loginAs('accountant@example.com', password);
    const effectiveDate = `2099-01-${String(10 + Math.floor(Math.random() * 20)).padStart(2, '0')}`;

    const createResponse = await server.request('/api/rates', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        currency: CURRENCIES.USD,
        rateToGbp: 0.71,
        effectiveDate,
      }),
    });
    expect(createResponse.status).toBe(201);
    const created = await createResponse.json();
    expect(created.rate.rateToGbp).toBe(0.71);
    expect(created.rate.effectiveDate).toBe(effectiveDate);

    const patchResponse = await server.request(`/api/rates/${created.rate.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({ rateToGbp: 0.72 }),
    });
    expect(patchResponse.status).toBe(200);
    const patched = await patchResponse.json();
    expect(patched.rate.rateToGbp).toBe(0.72);

    const listResponse = await server.request('/api/rates');
    expect(listResponse.status).toBe(200);
    const listBody = await listResponse.json();
    expect(listBody.rates.some((rate) => rate.id === created.rate.id)).toBe(true);

    const deleteResponse = await server.request(`/api/rates/${created.rate.id}`, {
      method: 'DELETE',
      headers: { 'x-csrf-token': csrfToken },
    });
    expect(deleteResponse.status).toBe(200);

    const listAfterDelete = await server.request('/api/rates');
    const afterBody = await listAfterDelete.json();
    expect(afterBody.rates.some((rate) => rate.id === created.rate.id)).toBe(false);
  });

  it('rejects employee access', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);
    const response = await server.request('/api/rates', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        currency: CURRENCIES.EUR,
        rateToGbp: 0.9,
        effectiveDate: '2099-06-01',
      }),
    });
    expect(response.status).toBe(403);
  });
});
