import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendList, sendSuccess } from '../../utils/response.js';
import * as cvService from './cvService.js';
import * as service from './service.js';

export const getMe = asyncHandler(async (req, res) => sendSuccess(res, await service.getMe(req.user)));

export const updateMe = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.updateMe(req.user, req.body)),
);

export const setAvatar = asyncHandler(async (req, res) => sendSuccess(res, await service.setAvatar(req.user, req.image)));
export const removeAvatar = asyncHandler(async (req, res) => sendSuccess(res, await service.removeAvatar(req.user)));

export const listSavedJobs = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listSavedJobs(req.user, req.query);
  sendList(res, items, meta);
});

export const saveJob = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.saveJob(req.user, req.params.jobId)),
);

export const unsaveJob = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.unsaveJob(req.user, req.params.jobId)),
);

// overwrite có thể gửi qua query (?overwrite=true) hoặc trường form/JSON; đã chuẩn hóa thành boolean bởi cvOptionsSchema
const overwriteOf = (req) => Boolean(req.body?.overwrite ?? req.query?.overwrite);

export const uploadCv = asyncHandler(async (req, res) =>
  sendSuccess(res, await cvService.upload(req.user, req.file, { overwrite: overwriteOf(req) })),
);

export const reparseCv = asyncHandler(async (req, res) =>
  sendSuccess(res, await cvService.reparse(req.user, { overwrite: overwriteOf(req) })),
);

export const getParsedCv = asyncHandler(async (req, res) => sendSuccess(res, await cvService.getParsed(req.user)));

export const applyParsedCv = asyncHandler(async (req, res) =>
  sendSuccess(res, await cvService.applyParsed(req.user, { overwrite: overwriteOf(req) })),
);

export const deleteCv = asyncHandler(async (req, res) => sendSuccess(res, await cvService.remove(req.user)));

export const downloadCv = asyncHandler(async (req, res, next) => {
  const { file, downloadName } = await cvService.getFile(req.user);
  res.download(file, downloadName, (err) => {
    if (err && !res.headersSent) next(err);
  });
});
