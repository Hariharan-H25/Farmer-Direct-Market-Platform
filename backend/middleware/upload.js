import multer from 'multer';
import path from 'path';
import Media from '../models/Media.js';

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

// Magic-byte verification prevents spoofed executables/HTML renamed to .jpg
export const detectValidImageMime = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: "RIFF".... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
};

const imageFileFilter = (req, file, cb) => {
  const mime = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (ALLOWED_MIME_TYPES.has(mime) && ALLOWED_EXTENSIONS.has(ext)) {
    return cb(null, true);
  }
  cb(new Error('Only image files (JPG, JPEG, PNG, WEBP) up to 5MB are allowed.'), false);
};

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 5
  },
  fileFilter: imageFileFilter
});

export const handleUploadMiddleware = (multerMiddleware) => (req, res, next) => {
  multerMiddleware(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'Image file size exceeds the 5MB limit.' });
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        return res.status(400).json({ message: 'Maximum 5 images can be uploaded at once.' });
      }
      return res.status(400).json({ message: `Upload error: ${err.message}` });
    }
    return res.status(400).json({ message: err.message || 'Invalid file upload.' });
  });
};

export const saveUploadedImage = async (file, { purpose = 'other', uploadedBy = null } = {}) => {
  if (!file || !file.buffer) {
    throw new Error('No image buffer provided.');
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES || file.buffer.length > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('Image file size exceeds the 5MB limit.');
  }

  const detectedMime = detectValidImageMime(file.buffer);
  if (!detectedMime) {
    throw new Error('Invalid or corrupted image content. Only real JPEG, PNG, or WEBP images are accepted.');
  }

  const safeFilename = (file.originalname || 'upload.jpg')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);

  const mediaDoc = await Media.create({
    filename: safeFilename,
    contentType: detectedMime,
    size: file.buffer.length,
    data: file.buffer,
    purpose,
    uploadedBy
  });

  return {
    mediaId: mediaDoc._id.toString(),
    url: `/api/media/${mediaDoc._id.toString()}`,
    contentType: detectedMime,
    size: mediaDoc.size
  };
};
