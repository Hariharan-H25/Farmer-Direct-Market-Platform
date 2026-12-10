import express from 'express';
import {
  chatBot,
  diagnoseCropDisease,
  cropRecommendation,
  priceRecommendation,
  getSmartRecommendations
} from '../controllers/aiController.js';
import { imageUpload, handleUploadMiddleware } from '../middleware/upload.js';

const router = express.Router();

router.post('/chat', chatBot);
router.post('/diagnose-crop', handleUploadMiddleware(imageUpload.single('cropImage')), diagnoseCropDisease);
router.post('/crop-recommendation', cropRecommendation);
router.post('/price-recommendation', priceRecommendation);
router.get('/recommendations', getSmartRecommendations);

export default router;
