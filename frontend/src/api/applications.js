import api, { unwrap, unwrapList } from './axios';

export const applyJob = (jobId, body) => api.post(`/jobs/${jobId}/apply`, body).then(unwrap);
export const listMyApplications = (params) => api.get('/applications/me', { params }).then(unwrapList);
export const withdrawApplication = (id) => api.patch(`/applications/${id}/withdraw`).then(unwrap);
export const listJobApplications = (jobId, params) =>
  api.get(`/jobs/${jobId}/applications`, { params }).then(unwrapList);
// Employer mở đơn thì backend gọi LLM viết nhận xét (có thể vài chục giây; LLM lỗi thì tới ~3 phút rồi trả câu mẫu)
export const getApplication = (id) => api.get(`/applications/${id}`, { timeout: 200000 }).then(unwrap);
export const updateApplicationStatus = (id, body) => api.patch(`/applications/${id}/status`, body).then(unwrap);
export const downloadApplicationCv = (id) =>
  api.get(`/applications/${id}/cv`, { responseType: 'blob' }).then((res) => res.data);
