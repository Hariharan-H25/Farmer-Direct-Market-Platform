import express from 'express';
import mongoose from 'mongoose';
import Media from '../models/Media.js';
import { authenticateUser } from '../middleware/auth.js';
import { imageUpload, handleUploadMiddleware, saveUploadedImage } from '../middleware/upload.js';

const router = express.Router();

// Serve stored image securely by ID
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Media not found.' });
  }

  try {
    const media = await Media.findById(id);
    if (!media) {
      return res.status(404).json({ message: 'Media not found.' });
    }

    res.setHeader('Content-Type', media.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(media.data);
  } catch (err) {
    res.status(500).json({ message: 'Failed to retrieve media.' });
  }
});

// Authenticated single-image upload utility
router.post('/upload', authenticateUser, handleUploadMiddleware(imageUpload.single('image')), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Image file is required.' });
    }
    const purpose = ['product', 'profile', 'delivery_proof', 'crop_diagnosis', 'other'].includes(req.body.purpose)
      ? req.body.purpose
      : 'other';

    const saved = await saveUploadedImage(req.file, {
      purpose,
      uploadedBy: req.userId
    });
    res.status(201).json(saved);
  } catch (err) {
    res.status(400).json({ message: err.message || 'Image upload failed.' });
  }
});

export default router;
