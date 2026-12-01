import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPORT_STATUSES } from '../shared/index.js';
import { startTestServer } from './helpers/http.js';

const password = process.env.SEED_PASSWORD;

const tripPayload = {
  title: `Test trip ${Date.now()}`,
  destination: 'Minsk',
  startDate: '2025-12-01',
  endDate: '2025-12-05',
};

describe('trips api', () => {
  let server;

  beforeAll(async () => {
    if (!password) {
      throw new Error('SEED_PASSWORD is required for trips tests');
    }
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('employee create → list → get', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);

    const createResponse = await server.request('/api/trips', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify(tripPayload),
    });
    expect(createResponse.status).toBe(201);
    const created = await createResponse.json();
    expect(created.trip.title).toBe(tripPayload.title);
    expect(created.trip.report.status).toBe(REPORT_STATUSES.DRAFT);

    const listResponse = await server.request('/api/trips');
    expect(listResponse.status).toBe(200);
    const listBody = await listResponse.json();
    expect(listBody.trips.some((trip) => trip.id === created.trip.id)).toBe(true);

    const getResponse = await server.request(`/api/trips/${created.trip.id}`);
    expect(getResponse.status).toBe(200);
    const getBody = await getResponse.json();
    expect(getBody.trip.destination).toBe('Minsk');
    expect(getBody.trip.report.id).toBe(created.trip.report.id);
  });

  it('employee can patch draft trip', async () => {
    const { csrfToken } = await server.loginAs('employee@example.com', password);

    const createResponse = await server.request('/api/trips', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        ...tripPayload,
        title: `Patch trip ${Date.now()}`,
      }),
    });
    const created = await createResponse.json();

    const patchResponse = await server.request(`/api/trips/${created.trip.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({ destination: 'London' }),
    });
    expect(patchResponse.status).toBe(200);
    const patched = await patchResponse.json();
    expect(patched.trip.destination).toBe('London');
  });

  it('rejects unauthenticated create', async () => {
    const anon = await startTestServer();
    try {
      const csrfToken = await anon.getCsrfToken();
      const response = await anon.request('/api/trips', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify(tripPayload),
      });
      expect(response.status).toBe(401);
    } finally {
      await anon.close();
    }
  });

  it('rejects accountant create', async () => {
    const accountantServer = await startTestServer();
    try {
      const { csrfToken } = await accountantServer.loginAs('accountant@example.com', password);
      const response = await accountantServer.request('/api/trips', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify(tripPayload),
      });
      expect(response.status).toBe(403);
    } finally {
      await accountantServer.close();
    }
  });
});
