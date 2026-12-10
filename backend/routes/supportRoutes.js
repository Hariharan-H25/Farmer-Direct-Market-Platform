import express from 'express';
import { createTicket, getMyTickets } from '../controllers/supportController.js';
import { authenticateUser } from '../middleware/auth.js';

const router = express.Router();

router.post('/', authenticateUser, createTicket);
router.get('/my-tickets', authenticateUser, getMyTickets);

export default router;
