import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendList, sendSuccess } from '../../utils/response.js';
import * as service from './service.js';

export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.list(req.user.id, req.query);
  sendList(res, items, meta);
});

export const markRead = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.markRead(req.user.id, req.params.id)),
);

export const markAllRead = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.markAllRead(req.user.id)),
);
