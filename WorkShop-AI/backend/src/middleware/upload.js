const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { BUCKETS, MAX_FILE_BYTES, bucketDir } = require('../config/storage');

const EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

function normalizeError(err) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return Object.assign(new Error('File too large'), { statusCode: 413, code: 'FILE_TOO_LARGE' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return Object.assign(new Error('Too many files'), { statusCode: 400, code: 'TOO_MANY_FILES' });
    }
    return Object.assign(err, { statusCode: 400 });
  }
  return err;
}

function uploadTo(bucketName, { maxCount = 1, field = 'file' } = {}) {
  const bucket = BUCKETS[bucketName];
  if (!bucket) throw new Error(`Unknown bucket: ${bucketName}`);

  const dir = bucketDir(bucketName);
  fs.mkdirSync(dir, { recursive: true });

  const instance = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, dir),
      // 永远不用客户端给的文件名
      filename: (req, file, cb) => cb(null, crypto.randomUUID() + (EXT[file.mimetype] || '')),
    }),
    limits: { fileSize: MAX_FILE_BYTES, files: maxCount },
    fileFilter: (req, file, cb) => {
      if (!bucket.mime.includes(file.mimetype)) {
        return cb(Object.assign(
          new Error(`Unsupported file type: ${file.mimetype}`),
          { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' }
        ));
      }
      cb(null, true);
    },
  });

  const handler = maxCount === 1
    ? instance.single(field)
    : instance.array(field, maxCount);

  return (req, res, next) => handler(req, res, (err) => {
    if (err) return next(normalizeError(err));
    const files = req.files || (req.file ? [req.file] : []);
    for (const f of files) {
      f.storageKey = path.posix.join(bucket.visibility, bucket.dir, f.filename);
    }
    next();
  });
}

module.exports = { uploadTo };
