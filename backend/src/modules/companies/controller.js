import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendList, sendSuccess } from '../../utils/response.js';
import { sendImageFile } from '../media/controller.js';
import * as service from './service.js';
import * as verification from './verification.js';

export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.list(req.query, req.user);
  sendList(res, items, meta);
});

export const getMine = asyncHandler(async (req, res) => sendSuccess(res, await service.getMine(req.user)));

export const updateMine = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.updateMine(req.user, req.body)),
);

export const setLogo = asyncHandler(async (req, res) => sendSuccess(res, await service.setLogo(req.user, req.image)));
export const setCover = asyncHandler(async (req, res) => sendSuccess(res, await service.setCover(req.user, req.image)));
export const removeLogo = asyncHandler(async (req, res) => sendSuccess(res, await service.removeLogo(req.user)));
export const removeCover = asyncHandler(async (req, res) => sendSuccess(res, await service.removeCover(req.user)));

export const getPublic = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.getPublic(req.params.id, req.user)),
);

export const employerStats = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.employerStats(req.user)),
);

export const getLogo = asyncHandler(async (req, res, next) => {
  const file = await service.getLogoFile(req.params.id);
  sendImageFile(res, file, next);
});

export const submitVerification = asyncHandler(async (req, res) =>
  sendSuccess(res, await verification.submitVerification(req.user, req.body, req.file)),
);
