import api, { unwrap, unwrapList } from './axios';

export const getMyProfile = () => api.get('/candidates/me').then(unwrap);
export const updateMyProfile = (body) => api.put('/candidates/me', body).then(unwrap);

// v1.22: ảnh đại diện. `file` là Blob đã cắt từ ImageUploader; trả { avatarPath }
export const uploadAvatar = (file) => {
  const form = new FormData();
  form.append('avatar', file, file.name || 'avatar.jpg');
  return api.post('/candidates/me/avatar', form).then(unwrap);
};
export const deleteAvatar = () => api.delete('/candidates/me/avatar').then(unwrap);

const CV_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// Trả { cv, parsed }
export const uploadCv = (file) => {
  const form = new FormData();
  // Backend kiểm tra cả mimetype; trình duyệt/Windows hay báo rỗng hoặc application/octet-stream (curl thì đúng), nên suy ra từ đuôi file
  const mime = CV_MIME[file.name.split('.').pop().toLowerCase()];
  form.append('cv', mime && file.type !== mime ? new File([file], file.name, { type: mime }) : file);
  return api.post('/candidates/me/cv', form, { timeout: 120000 }).then(unwrap);
};
// overwrite=true: nút "Dùng kết quả AI" (CONTRACT 8.2)
export const reparseCv = ({ overwrite = false } = {}) =>
  api.post('/candidates/me/cv/reparse', overwrite ? { overwrite: true } : null, { timeout: 120000 }).then(unwrap);
export const deleteCv = () => api.delete('/candidates/me/cv').then(unwrap);
export const downloadMyCv = () =>
  api.get('/candidates/me/cv/download', { responseType: 'blob' }).then((res) => res.data);

export const listSavedJobs = (params) => api.get('/candidates/me/saved-jobs', { params }).then(unwrapList);
export const saveJob = (jobId) => api.post(`/candidates/me/saved-jobs/${jobId}`).then(unwrap);
export const unsaveJob = (jobId) => api.delete(`/candidates/me/saved-jobs/${jobId}`).then(unwrap);

// v1.6: kết quả phân tích đã lưu (không gọi LLM). Trả { cv, parsed }; CV_REQUIRED nếu chưa có
export const getParsedCv = () => api.get('/candidates/me/cv/parsed').then(unwrap);
// v1.6: áp kết quả đã lưu vào hồ sơ, không gọi LLM. Trả { cv, parsed }
export const applyParsedCv = ({ overwrite = false } = {}) =>
  api.post('/candidates/me/cv/apply-parsed', { overwrite }).then(unwrap);
