import api, { unwrap } from './axios';

export const getRecommendations = (params) => api.get('/ai/recommendations', { params }).then(unwrap);


export const getMatch = (jobId) => api.get(`/ai/match/${jobId}`).then(unwrap);
export const getCandidatesForJob = (jobId, params) =>
  api.get(`/ai/candidates-for-job/${jobId}`, { params }).then(unwrap);
export const createAdvice = (body) => api.post('/ai/advice', body, { timeout: 120000 }).then(unwrap);
export const listAdvice = () => api.get('/ai/advice').then(unwrap);
export const getAdvice = (id) => api.get(`/ai/advice/${id}`).then(unwrap);
