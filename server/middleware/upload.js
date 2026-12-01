import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import multer from 'multer';

const allowedMime = new Set(['image/jpeg', 'image/png', 'application/pdf']);

const uploadDir = process.env.UPLOAD_DIR || 'uploads';
mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '';
    cb(null, `${randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!allowedMime.has(file.mimetype)) {
      cb(new Error('Чек должен быть в формате JPEG, PNG или PDF'));
      return;
    }
    cb(null, true);
  },
});

export function uploadReceipt(req, res, next) {
  upload.single('receipt')(req, res, (err) => {
    if (err) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Размер файла чека не должен превышать 5 МБ'
          : err.message;
      res.status(400).json({ error: message });
      return;
    }
    next();
  });
}
