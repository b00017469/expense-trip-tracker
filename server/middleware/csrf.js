import { doubleCsrf } from 'csrf-csrf';

function getCsrfSecret() {
  const secret = process.env.CSRF_SECRET;
  if (!secret) {
    throw new Error('CSRF_SECRET is required');
  }
  return secret;
}

export const { generateToken, doubleCsrfProtection, invalidCsrfTokenError } = doubleCsrf({
  getSecret: getCsrfSecret,
  getSessionIdentifier: () => '',
  cookieName: 'x-csrf-token',
  cookieOptions: {
    sameSite: 'lax',
    path: '/',
    secure: false,
    httpOnly: true,
  },
  getTokenFromRequest: (req) => req.headers['x-csrf-token'],
});
