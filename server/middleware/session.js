import cookieParser from 'cookie-parser';
import cookieSession from 'cookie-session';

export function sessionMiddleware() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error('SESSION_SECRET is required');
  }

  return [
    cookieParser(),
    cookieSession({
      name: 'session',
      keys: [secret],
      maxAge: 24 * 60 * 60 * 1000,
      sameSite: 'lax',
      httpOnly: true,
      secure: false,
    }),
  ];
}
