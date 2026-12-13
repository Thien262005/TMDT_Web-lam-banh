// customCake.routes.js – /api/custom-cake/* (công khai)
import { Router } from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { getCustomCakeOptions } from '../services/customCakeService.js';

const router = Router();

router.get('/options', asyncHandler(async (req, res) => {
  res.json(await getCustomCakeOptions());
}));

export default router;
