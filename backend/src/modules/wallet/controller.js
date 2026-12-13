import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendList, sendSuccess } from '../../utils/response.js';
import * as admin from './admin.js';
import * as bank from './bank.js';
import * as orders from './orders.js';
import * as service from './service.js';

export const pricing = asyncHandler(async (req, res) => sendSuccess(res, { ...service.pricing(), ...bank.pricingFlags() }));
export const getWallet = asyncHandler(async (req, res) => sendSuccess(res, await service.getWallet(req.user)));

export const listTransactions = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listTransactions(req.user, req.query);
  sendList(res, items, meta);
});

export const createOrder = asyncHandler(async (req, res) =>
  sendSuccess(res, await orders.createOrder(req.user, req.body, req.ip), 201),
);

export const listOrders = asyncHandler(async (req, res) => {
  const { items, meta } = await orders.listOrders(req.user, req.query);
  sendList(res, items, meta);
});

export const getOrder = asyncHandler(async (req, res) => sendSuccess(res, await orders.getOrder(req.user, req.params.id)));

export const resumeOrder = asyncHandler(async (req, res) => sendSuccess(res, await orders.resumeOrder(req.user, req.params.id, req.ip)));
export const cancelOrder = asyncHandler(async (req, res) => sendSuccess(res, await orders.cancelOrder(req.user, req.params.id)));

export const verifyReturn = asyncHandler(async (req, res) => sendSuccess(res, await orders.verifyReturn(req.query)));

// IPN trả JSON { RspCode, Message } theo định dạng của VNPAY, không bọc { success, data }
export const vnpayIpn = asyncHandler(async (req, res) => res.json(await orders.processCallback('vnpay', req.query)));

export const mockIpn = asyncHandler(async (req, res) => {
  if (env.isProd) throw new ApiError('NOT_FOUND', 'Không tìm thấy đường dẫn');
  res.json(await orders.processCallback('mock', req.query));
});

export const mockPay = asyncHandler(async (req, res) => sendSuccess(res, await orders.mockPay(req.user, req.body)));

// Webhook trả đúng định dạng nhà cung cấp mong đợi, không bọc { success, data }
export const bankWebhook = asyncHandler(async (req, res) => {
  const { status, body } = await bank.handleWebhook(req.headers, req.body);
  res.status(status).json(body);
});

export const simulateBank = asyncHandler(async (req, res) => sendSuccess(res, await bank.simulatePayment(req.user, req.params.id)));

// Admin
export const adminOrders = asyncHandler(async (req, res) => {
  const { items, meta } = await admin.listOrders(req.query);
  sendList(res, items, meta);
});

export const adminTransactions = asyncHandler(async (req, res) => {
  const { items, meta } = await admin.listTransactions(req.query);
  sendList(res, items, meta);
});

export const adminUserWallet = asyncHandler(async (req, res) => sendSuccess(res, await admin.getUserWallet(req.params.id)));
export const adminAdjust = asyncHandler(async (req, res) => sendSuccess(res, await admin.adjust(req.user, req.body), 201));
export const adminReport = asyncHandler(async (req, res) => sendSuccess(res, await admin.report(req.query)));
