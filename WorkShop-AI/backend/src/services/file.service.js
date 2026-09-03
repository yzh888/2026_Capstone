const fs = require('fs');
const { absolutePathFor } = require('../config/storage');
const { AppError } = require('../utils/app-error');
const fsPromises = require('node:fs/promises');

function sendPrivateFile(res, storageKey, { downloadName } = {}) {
  const abs = absolutePathFor(storageKey);
  if (!fs.existsSync(abs)) {
    throw new AppError(404, 'FILE_NOT_FOUND', 'The requested file was not found.');
  }
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (downloadName) {
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(downloadName)}"`);
  }
  return res.sendFile(abs);
}

async function discardStoredFile(storageKey) {
  if (!storageKey) return;

  try {
    await fsPromises.unlink(absolutePathFor(storageKey));
  } catch (_error) {
    // Best-effort cleanup.
  }
}

module.exports = { sendPrivateFile, discardStoredFile };
