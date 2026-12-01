import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendList, sendSuccess } from '../../utils/response.js';
import * as reports from './reports.js';
import * as service from './service.js';

export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.list(req.query, req.user);
  sendList(res, items, meta);
});

export const getById = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.getById(req.params.id, req.user)),
);

export const create = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.create(req.user, req.body), 201),
);

export const update = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.update(req.user, req.params.id, req.body)),
);

export const changeStatus = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.changeStatus(req.user, req.params.id, req.body.status)),
);

export const remove = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.remove(req.user, req.params.id)),
);

export const listMine = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listMine(req.user, req.query);
  sendList(res, items, meta);
});

export const report = asyncHandler(async (req, res) =>
  sendSuccess(res, await reports.createReport(req.user, req.params.id, req.body), 201),
);
