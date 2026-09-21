const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { AppError } = require('../utils/app-error');
const { BUCKETS, MAX_FILE_BYTES, bucketDir } = require('../config/storage');

const EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  // Without an entry here the stored file would have no extension at all.
  'video/mp4': '.mp4',
};

function normalizeError(err) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new AppError(413, 'FILE_TOO_LARGE', 'Uploaded file exceeds the size limit.');
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return new AppError(400, 'TOO_MANY_FILES', 'Too many files in this request.');
    }
    return new AppError(400, 'UPLOAD_ERROR', err.message);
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
        return cb(new AppError(
          415, 'UNSUPPORTED_MEDIA_TYPE',
          `Unsupported file type: ${file.mimetype}`,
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

// multer writes to disk before any downstream middleware runs, so a request
// rejected by validation, authorisation, or the service layer leaves a file
// behind. Hooking the response lifecycle catches every failure path at once,
// including ones added later.
function cleanupFailedUploads(request, response, next) {
  response.on('finish', () => {
    if (response.statusCode < 400) return;
    const files = request.files || (request.file ? [request.file] : []);
    for (const file of files) {
      fs.unlink(file.path, () => {});
    }
  });
  next();
}

module.exports = { cleanupFailedUploads, uploadTo };
