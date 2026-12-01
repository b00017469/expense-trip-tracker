import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestServer } from './helpers/http.js';

const email = 'employee@example.com';
const password = process.env.SEED_PASSWORD;

describe('auth api', () => {
  let server;

  beforeAll(async () => {
    if (!password) {
      throw new Error('SEED_PASSWORD is required for auth tests');
    }
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('csrf → login → me → logout → me 401', async () => {
    const csrfToken = await server.getCsrfToken();

    const loginResponse = await server.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({ email, password }),
    });
    expect(loginResponse.status).toBe(200);
    const loginBody = await loginResponse.json();
    expect(loginBody.user.email).toBe(email);
    expect(loginBody.user.role).toBe('employee');
    expect(loginBody.user.password_hash).toBeUndefined();

    const meResponse = await server.request('/api/auth/me');
    expect(meResponse.status).toBe(200);
    const meBody = await meResponse.json();
    expect(meBody.user.email).toBe(email);

    const logoutResponse = await server.request('/api/auth/logout', {
      method: 'POST',
      headers: {
        'x-csrf-token': csrfToken,
      },
    });
    expect(logoutResponse.status).toBe(200);

    const meAfterLogout = await server.request('/api/auth/me');
    expect(meAfterLogout.status).toBe(401);
  });

  it('rejects invalid password', async () => {
    const csrfToken = await server.getCsrfToken();
    const response = await server.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({ email, password: 'wrong-password' }),
    });
    expect(response.status).toBe(401);
  });

  it('rejects login without csrf', async () => {
    const response = await server.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });
    expect(response.status).toBe(403);
  });
});
