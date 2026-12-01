import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendList, sendSuccess } from '../../utils/response.js';
import * as service from './service.js';

export const follow = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.followCompany(req.user, req.params.id)),
);
export const unfollow = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.unfollowCompany(req.user, req.params.id)),
);
export const listFollowed = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listFollowed(req.user, req.query);
  sendList(res, items, meta);
});

export const listSearches = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listSearches(req.user, req.query);
  sendList(res, items, meta);
});
export const createSearch = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.createSearch(req.user, req.body), 201),
);
export const updateSearch = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.updateSearch(req.user, req.params.id, req.body)),
);
export const deleteSearch = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.deleteSearch(req.user, req.params.id)),
);

export const unsubscribe = asyncHandler(async (req, res) => sendSuccess(res, await service.unsubscribe(req.body)));

export const getSettings = asyncHandler(async (req, res) => sendSuccess(res, await service.getSettings(req.user.id)));
export const updateSettings = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.updateSettings(req.user.id, req.body)),
);
