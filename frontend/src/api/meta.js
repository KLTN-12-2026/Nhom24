import api, { unwrap } from './axios';

export const searchSkills = (q) => api.get('/meta/skills', { params: { q } }).then(unwrap);
export const getEnums = () => api.get('/meta/enums').then(unwrap);
export const health = () => api.get('/health').then(unwrap);
export const getStats = () => api.get('/meta/stats').then(unwrap);
export const getIndustries = () => api.get('/meta/industries').then(unwrap);
export const getProvinces = () => api.get('/meta/provinces').then(unwrap);
export const getCities = () => api.get('/meta/cities').then(unwrap);
