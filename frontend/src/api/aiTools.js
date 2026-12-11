import api, { unwrap } from './axios';

// Công cụ AI cho ứng viên (CONTRACT 8.13). Tạo mới có thể mất vài chục giây khi AI thật xử lý.
const SLOW = { timeout: 120000 };

export const getAiUsage = () => api.get('/ai/usage').then(unwrap);
export const createCvReview = (body) => api.post('/ai/cv-reviews', body, SLOW).then(unwrap);
export const createCoverLetter = (body) => api.post('/ai/cover-letters', body, SLOW).then(unwrap);
export const createInterviewSet = (body) => api.post('/ai/interview-sets', body, SLOW).then(unwrap);
export const listInterviewSets = (params) => api.get('/ai/interview-sets', { params }).then(unwrap);
export const getInterviewSet = (id) => api.get(`/ai/interview-sets/${id}`).then(unwrap);
export const answerQuestion = (id, body) => api.post(`/ai/interview-sets/${id}/answers`, body, SLOW).then(unwrap);
