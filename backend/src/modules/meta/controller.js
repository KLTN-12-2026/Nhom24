import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import * as metaService from './service.js';

export const skills = (req, res) => sendSuccess(res, metaService.suggestSkills(req.query.q));
export const cities = asyncHandler(async (req, res) => sendSuccess(res, await metaService.listCities()));
export const provinces = asyncHandler(async (req, res) => sendSuccess(res, await metaService.listProvinces()));
export const industries = asyncHandler(async (req, res) => sendSuccess(res, await metaService.listIndustries()));
export const stats = asyncHandler(async (req, res) => sendSuccess(res, await metaService.getStats()));
export const enums = (req, res) => sendSuccess(res, metaService.getEnums());
export const health = (req, res) => sendSuccess(res, metaService.getHealth());
