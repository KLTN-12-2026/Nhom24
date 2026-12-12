import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import * as service from './service.js';
import * as tools from './tools.service.js';

export const recommendations = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.recommendations(req.user, req.query)),
);

export const matchJob = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.matchJob(req.user, req.params.jobId)),
);

export const candidatesForJob = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.candidatesForJob(req.user, req.params.jobId, req.query)),
);

export const createAdvice = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.createAdvice(req.user, req.body)),
);

export const listAdvice = asyncHandler(async (req, res) => sendSuccess(res, await service.listAdvice(req.user)));

export const getAdvice = asyncHandler(async (req, res) =>
  sendSuccess(res, await service.getAdvice(req.user, req.params.id)),
);

// Công cụ AI cho ứng viên (v1.21, mục 8.13)
export const aiUsage = asyncHandler(async (req, res) => sendSuccess(res, await tools.usage(req.user)));

export const createCvReview = asyncHandler(async (req, res) =>
  sendSuccess(res, await tools.createCvReview(req.user, req.body)),
);

export const createCoverLetter = asyncHandler(async (req, res) =>
  sendSuccess(res, await tools.createCoverLetter(req.user, req.body)),
);

export const createInterviewSet = asyncHandler(async (req, res) =>
  sendSuccess(res, await tools.createInterviewSet(req.user, req.body)),
);

export const listInterviewSets = asyncHandler(async (req, res) =>
  sendSuccess(res, await tools.listInterviewSets(req.user, req.query)),
);

export const getInterviewSet = asyncHandler(async (req, res) =>
  sendSuccess(res, await tools.getInterviewSet(req.user, req.params.id)),
);

export const answerQuestion = asyncHandler(async (req, res) => {
  const { practice, created } = await tools.answerQuestion(req.user, req.params.id, req.body);
  sendSuccess(res, practice, created ? 201 : 200);
});
