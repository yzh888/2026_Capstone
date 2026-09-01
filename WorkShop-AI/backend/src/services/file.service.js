const fs = require('fs');
const { absolutePathFor } = require('../config/storage');

function sendPrivateFile(res, storageKey, { downloadName } = {}) {
  const abs = absolutePathFor(storageKey);
  if (!fs.existsSync(abs)) {
    throw Object.assign(new Error('File not found'), { statusCode: 404, code: 'FILE_NOT_FOUND' });
  }
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (downloadName) {
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(downloadName)}"`);
  }
  return res.sendFile(abs);
}

module.exports = { sendPrivateFile };
