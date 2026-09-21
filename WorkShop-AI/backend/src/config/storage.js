const path = require('path');
const { AppError } = require('../utils/app-error');

const UPLOAD_ROOT = path.resolve(
  process.env.UPLOAD_ROOT || path.join(__dirname, '../../uploads')
);
const MAX_FILE_BYTES = Number(process.env.UPLOAD_MAX_BYTES || 5 * 1024 * 1024);
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || 'http://localhost:3001';

const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

const BUCKETS = {
  portfolio:  { visibility: 'public',  dir: 'portfolio',  mime: IMAGE_MIME },
  avatar:     { visibility: 'public',  dir: 'avatar',     mime: IMAGE_MIME },
  credential: { visibility: 'private', dir: 'credential', mime: [...IMAGE_MIME, 'application/pdf'] },
  // Customer photos and short clips attached to a service request. Private:
  // the static /uploads mount only ever serves the public tree.
  'request-attachment': {
    visibility: 'private',
    dir: 'request-attachment',
    mime: [...IMAGE_MIME, 'video/mp4'],
  },
};

function bucketDir(name) {
  const b = BUCKETS[name];
  if (!b) throw new Error(`Unknown bucket: ${name}`);
  return path.join(UPLOAD_ROOT, b.visibility, b.dir);
}

// storageKey 形如 "public/portfolio/uuid.jpg" —— 这就是存进数据库的值
function absolutePathFor(storageKey) {
  const abs = path.resolve(UPLOAD_ROOT, storageKey);
  if (abs !== UPLOAD_ROOT && !abs.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid storage key.');
  }
  return abs;
}

// 只有 public 的才有直链；private 的返回 null，必须走鉴权接口
function toPublicUrl(storageKey) {
  if (!storageKey || !storageKey.startsWith('public/')) return null;
  return `${PUBLIC_BASE_URL}/uploads/${storageKey.slice('public/'.length)}`;
}

module.exports = {
  UPLOAD_ROOT, MAX_FILE_BYTES, BUCKETS,
  bucketDir, absolutePathFor, toPublicUrl,
};
