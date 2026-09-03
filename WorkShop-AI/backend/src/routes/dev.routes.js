const express = require('express');
const { uploadTo } = require('../middleware/upload');
const { toPublicUrl } = require('../config/storage');

const router = express.Router();

router.post('/upload-test', uploadTo('portfolio'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: { code: 'NO_FILE', message: 'field name must be "file"' } });
  }
  res.status(201).json({
    storageKey: req.file.storageKey,
    publicUrl: toPublicUrl(req.file.storageKey),
    size: req.file.size,
    mimetype: req.file.mimetype,
    originalName: req.file.originalname,
  });
});

module.exports = router;
