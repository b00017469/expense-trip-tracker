import { createApp } from '../../server/app.js';

function parseSetCookie(headerValue) {
  const [pair] = headerValue.split(';');
  const eq = pair.indexOf('=');
  if (eq === -1) {
    return null;
  }
  return {
    name: pair.slice(0, eq).trim(),
    value: pair.slice(eq + 1).trim(),
  };
}

export async function startTestServer() {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const cookies = new Map();

  async function request(path, options = {}) {
    const headers = { ...(options.headers ?? {}) };
    if (cookies.size > 0) {
      headers.cookie = [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    }

    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      ...options,
      headers,
    });

    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [];

    for (const raw of setCookies) {
      const parsed = parseSetCookie(raw);
      if (parsed) {
        cookies.set(parsed.name, parsed.value);
      }
    }

    return response;
  }

  async function getCsrfToken() {
    const response = await request('/api/csrf');
    const body = await response.json();
    return body.csrfToken;
  }

  async function loginAs(email, password) {
    const csrfToken = await getCsrfToken();
    const response = await request('/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({ email, password }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`login failed: ${response.status} ${body}`);
    }
    return { csrfToken, response };
  }

  async function close() {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  return { request, getCsrfToken, loginAs, close };
}
