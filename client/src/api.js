async function getCsrfToken() {
  const response = await fetch('/api/csrf', { credentials: 'include' });
  if (!response.ok) {
    throw new Error('Не удалось получить CSRF-токен');
  }
  const data = await response.json();
  return data.csrfToken;
}

export async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { ...(options.headers || {}) };
  const needsCsrf = !['GET', 'HEAD', 'OPTIONS'].includes(method);

  if (needsCsrf) {
    headers['x-csrf-token'] = await getCsrfToken();
  }

  let body = options.body;
  if (body != null && !(body instanceof FormData) && typeof body === 'object') {
    headers['content-type'] = headers['content-type'] || 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch(path, {
    ...options,
    method,
    headers,
    body,
    credentials: 'include',
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message =
      typeof data === 'object' && data && data.error
        ? data.error
        : `Ошибка запроса (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

export const authApi = {
  me: () => api('/api/auth/me'),
  login: (email, password) => api('/api/auth/login', { method: 'POST', body: { email, password } }),
  logout: () => api('/api/auth/logout', { method: 'POST' }),
};

export const tripsApi = {
  list: () => api('/api/trips'),
  create: (payload) => api('/api/trips', { method: 'POST', body: payload }),
};

export const reportsApi = {
  list: () => api('/api/reports'),
  get: (id) => api(`/api/reports/${id}`),
  submit: (id) => api(`/api/reports/${id}/submit`, { method: 'POST' }),
  remove: (id) => api(`/api/reports/${id}`, { method: 'DELETE' }),
  requestClarification: (id, body) =>
    api(`/api/reports/${id}/request-clarification`, { method: 'POST', body: { body } }),
  approve: (id) => api(`/api/reports/${id}/approve`, { method: 'POST' }),
  addExpense: (id, formData) =>
    api(`/api/reports/${id}/expenses`, { method: 'POST', body: formData }),
  updateExpense: (reportId, expenseId, formData) =>
    api(`/api/reports/${reportId}/expenses/${expenseId}`, { method: 'PATCH', body: formData }),
  deleteExpense: (reportId, expenseId) =>
    api(`/api/reports/${reportId}/expenses/${expenseId}`, { method: 'DELETE' }),
};

export const ratesApi = {
  list: () => api('/api/rates'),
  create: (payload) => api('/api/rates', { method: 'POST', body: payload }),
  update: (id, payload) => api(`/api/rates/${id}`, { method: 'PATCH', body: payload }),
  remove: (id) => api(`/api/rates/${id}`, { method: 'DELETE' }),
};
