import { useQuery } from '@tanstack/react-query';
import { getEnums } from '../api/meta';
import * as constants from '../constants';

const DEFAULT_LIMITS = {
  maxCvSizeMb: 5,
  maxLogoSizeMb: 2,
  maxLicenseSizeMb: 5,
  requirePhoneOtp: false,
  phoneVerifyProvider: 'otp',
  applicationsPerDay: 30,
  unverifiedJobSubmissionsPerDay: 3,
};

const FALLBACK = {
  JOB_STATUS: constants.JOB_STATUS,
  APPLICATION_STATUS: constants.APPLICATION_STATUS,
  EMPLOYMENT_TYPE: constants.EMPLOYMENT_TYPE,
  WORK_MODE: constants.WORK_MODE,
  LEVEL: constants.LEVEL,
  EDUCATION: constants.EDUCATION,
  JOB_CATEGORY: constants.JOB_CATEGORY,
  USER_STATUS: constants.USER_STATUS,
  ROLES: constants.ROLES,
  NOTIFICATION_TYPE: constants.NOTIFICATION_TYPE,
  limits: DEFAULT_LIMITS,
};

/** Enum và giới hạn upload từ GET /meta/enums; chưa tải xong hoặc lỗi thì dùng constants.js (nhãn tiếng Việt vẫn lấy từ constants.js) */
export default function useEnums() {
  const { data } = useQuery({
    queryKey: ['meta', 'enums'],
    queryFn: getEnums,
    staleTime: Infinity,
    retry: 1,
  });
  return { ...FALLBACK, ...(data || {}), limits: { ...DEFAULT_LIMITS, ...(data?.limits || {}) } };
}
