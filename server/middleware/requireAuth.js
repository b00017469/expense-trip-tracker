export function requireAuth(req, res, next) {
  if (!req.session?.userId) {
    res.status(401).json({ error: 'Требуется вход' });
    return;
  }
  next();
}
