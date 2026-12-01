export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session?.userId) {
      res.status(401).json({ error: 'Требуется вход' });
      return;
    }
    if (!roles.includes(req.session.role)) {
      res.status(403).json({ error: 'Недостаточно прав' });
      return;
    }
    next();
  };
}
