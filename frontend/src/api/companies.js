import api, { unwrap, unwrapList } from './axios';

export const getMyCompany = () => api.get('/companies/me').then(unwrap);
export const updateMyCompany = (body) => api.put('/companies/me', body).then(unwrap);
// v1.22: ảnh công khai. `file` là Blob đã cắt từ ImageUploader; backend kiểm tra lại magic bytes và xử lý ảnh
const postImage = (url, field, file) => {
  const form = new FormData();
  form.append(field, file, file.name || `${field}.png`);
  return api.post(url, form).then(unwrap);
};
export const uploadLogo = (file) => postImage('/companies/me/logo', 'logo', file);
export const deleteLogo = () => api.delete('/companies/me/logo').then(unwrap);
export const uploadCover = (file) => postImage('/companies/me/cover', 'cover', file);
export const deleteCover = () => api.delete('/companies/me/cover').then(unwrap);
export const listCompanies = (params) => api.get('/companies', { params }).then(unwrapList);
export const getCompany = (id) => api.get(`/companies/${id}`).then(unwrap);

// v1.14: gửi hồ sơ xác minh (mã số thuế + giấy phép PDF/ảnh); `file` bỏ trống thì dùng lại giấy phép đã tải
export const submitCompanyVerification = ({ taxCode, file }) => {
  const form = new FormData();
  form.append('taxCode', taxCode);
  if (file) form.append('license', file);
  return api.post('/companies/me/verification', form).then(unwrap);
};
