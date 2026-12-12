import { Router } from 'express';
import * as controller from './controller.js';

const router = Router();

router.get('/media/:kind/:filename', controller.getImage);

export default router;
