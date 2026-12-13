import api, { unwrap } from './axios';

// v1.23: đồng ý điều khoản, xuất dữ liệu, xóa tài khoản (CONTRACT 8.15)
export const acceptTerms = () => api.post('/auth/accept-terms').then(unwrap);

/** Trả { blob, filename }: tệp JSON dữ liệu cá nhân */
export const exportMyData = (password) =>
  api.post('/auth/account/export', { ...(password && { password }) }, { responseType: 'blob' }).then((res) => {
    const disposition = res.headers['content-disposition'] || '';
    const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || 'du-lieu-ca-nhan.json';
    return { blob: res.data, filename };
  });

export const deleteMyAccount = ({ confirmEmail, password }) =>
  api.post('/auth/account/delete', { confirmEmail, ...(password && { password }) }).then(unwrap);
