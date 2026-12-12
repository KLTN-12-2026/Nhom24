import { Router } from 'express';
import { auth } from '../../middlewares/auth.js';
import { notFound } from '../../middlewares/error.js';
import { walletCallbackLimiter, walletOrderLimiter } from '../../middlewares/rateLimit.js';
import { role } from '../../middlewares/role.js';
import { validate } from '../../middlewares/validate.js';
import { simulationEnabled } from '../../providers/payment/bank.js';
import * as controller from './controller.js';
import { createOrderBodySchema, idParamsSchema, mockPayBodySchema, ordersQuerySchema, transactionsQuerySchema } from './validation.js';

// Ví điểm (CONTRACT 8.16). Callback và return là public nhưng có giới hạn theo IP đã băm và luôn xác minh chữ ký.
const router = Router();

router.get('/pricing', controller.pricing);
router.get('/return', walletCallbackLimiter, controller.verifyReturn);
router.get('/vnpay/ipn', walletCallbackLimiter, controller.vnpayIpn);
router.get('/mock/ipn', walletCallbackLimiter, controller.mockIpn);
// Webhook báo biến động số dư: công khai nhưng adapter xác thực khóa trong header
router.post('/bank/webhook', walletCallbackLimiter, controller.bankWebhook);
// Giả lập: không bật (hoặc production) thì trả 404 y hệt đường dẫn không tồn tại, trước cả bước đăng nhập
router.post(
  '/bank/simulate/:id',
  (req, res, next) => (simulationEnabled() ? next() : notFound(req, res, next)),
  auth,
  walletCallbackLimiter,
  validate({ params: idParamsSchema }),
  controller.simulateBank,
);

router.use(auth, role('candidate'));
router.get('/', controller.getWallet);
router.get('/transactions', validate({ query: transactionsQuerySchema }), controller.listTransactions);
router.post('/orders', walletOrderLimiter, validate({ body: createOrderBodySchema }), controller.createOrder);
router.get('/orders', validate({ query: ordersQuerySchema }), controller.listOrders);
router.get('/orders/:id', validate({ params: idParamsSchema }), controller.getOrder);
router.post('/orders/:id/pay', walletOrderLimiter, validate({ params: idParamsSchema }), controller.resumeOrder);
router.post('/orders/:id/cancel', walletOrderLimiter, validate({ params: idParamsSchema }), controller.cancelOrder);
router.post('/mock/pay', walletOrderLimiter, validate({ body: mockPayBodySchema }), controller.mockPay);

export default router;
