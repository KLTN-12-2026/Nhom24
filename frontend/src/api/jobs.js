import api, { unwrap, unwrapList } from './axios';

// `skill` lặp được (?skill=a&skill=b) nên tự tuần tự hóa mảng thành key lặp
const serialize = (params) => {
  const sp = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, x));
    else sp.append(k, v);
  });
  return sp.toString();
};

export const listJobs = (params) =>
  api.get('/jobs', { params, paramsSerializer: serialize }).then(unwrapList);
export const getJob = (id) => api.get(`/jobs/${id}`).then(unwrap);
export const createJob = (body) => api.post('/jobs', body).then(unwrap);
export const updateJob = (id, body) => api.put(`/jobs/${id}`, body).then(unwrap);
export const updateJobStatus = (id, status) => api.patch(`/jobs/${id}/status`, { status }).then(unwrap);
export const deleteJob = (id) => api.delete(`/jobs/${id}`).then(unwrap);
export const listMyJobs = (params) => api.get('/employer/jobs', { params }).then(unwrapList);
export const getEmployerStats = () => api.get('/employer/stats').then(unwrap);

// v1.14: báo cáo tin (reason: scam | incorrect | duplicate | other)
export const reportJob = (id, body) => api.post(`/jobs/${id}/report`, body).then(unwrap);
