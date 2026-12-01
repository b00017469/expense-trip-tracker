import argon2 from 'argon2';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Joi from 'joi';
import { sql } from '../../db/client.js';
import { requireAuth } from '../middleware/requireAuth.js';

const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().min(1).required(),
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
});

function toPublicUser(row) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
  };
}

export const authRouter = Router();

authRouter.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { error, value } = loginSchema.validate(req.body, { abortEarly: false });
    if (error) {
      res.status(400).json({ error: 'Некорректные данные входа' });
      return;
    }

    const [user] = await sql`
      SELECT id, email, password_hash, full_name, role
      FROM users
      WHERE email = ${value.email}
    `;

    if (!user || !(await argon2.verify(user.password_hash, value.password))) {
      res.status(401).json({ error: 'Неверный email или пароль' });
      return;
    }

    req.session.userId = user.id;
    req.session.role = user.role;
    res.json({ user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [user] = await sql`
      SELECT id, email, full_name, role
      FROM users
      WHERE id = ${req.session.userId}
    `;

    if (!user) {
      req.session = null;
      res.status(401).json({ error: 'Требуется вход' });
      return;
    }

    res.json({ user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
});
