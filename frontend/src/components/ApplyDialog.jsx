import { Alert, App, Button, Checkbox, Form, Input, Modal } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { applyJob } from '../api/applications';
import { resendVerification } from '../api/auth';
import { getErrorCode, getErrorDetails, getErrorMessage } from '../api/axios';
import { downloadMyCv } from '../api/candidates';
import { useAuth } from '../context/AuthContext';
import useEnums from '../hooks/useEnums';
import { phoneRule } from '../utils/phone';
import downloadBlob from './downloadBlob';
import CoverLetterDialog from './CoverLetterDialog';
import PhoneVerifyBox from './PhoneVerifyBox';
import { formatBytes, formatDate } from './jobFormat';

// Hộp thoại ứng tuyển: chọn CV từ hồ sơ, thư giới thiệu (CONTRACT 8.5 `coverLetter`), xác nhận rồi mới nộp
export default function ApplyDialog({ job, profile, open, onClose, coverLetterDraft = '' }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [agreed, setAgreed] = useState(false);
  const [cvRequired, setCvRequired] = useState(false);
  const [letterOpen, setLetterOpen] = useState(false);
  const { user, refreshUser } = useAuth();
  const { limits } = useEnums();
  const [resending, setResending] = useState(false);

  const emailBlocked = !user?.emailVerified;
  const hasPhone = !!user?.phone;
  // Khi bật REQUIRE_PHONE_OTP: số phải có và đã xác minh bằng mã trước khi nộp
  const otpBlocked = limits.requirePhoneOtp && !user?.phoneVerified;

  const cv = profile?.cv;
  const cvReady = profile ? cv?.parseStatus === 'done' : true; // chưa tải xong hồ sơ thì để server quyết định
  const needsCv = !cvReady || cvRequired;
  const company = job.company?.name || 'nhà tuyển dụng';

  const mutation = useMutation({
    mutationFn: (values) =>
      applyJob(job.id, {
        coverLetter: values.coverLetter?.trim() || undefined,
        ...(!hasPhone && values.phone?.trim() && { phone: values.phone.trim() }),
      }),
    onSuccess: () => {
      message.success('Đã nộp đơn ứng tuyển. Bạn theo dõi trạng thái trong mục Đơn ứng tuyển.');
      ['job', 'jobs', 'applications', 'recommendations'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
      form.resetFields();
      refreshUser().catch(() => {}); // số điện thoại vừa nhập đã được lưu vào tài khoản
      onClose();
    },
    onError: (err) => {
      const code = getErrorCode(err);
      if (code === 'CV_REQUIRED') setCvRequired(true);
      else if (code === 'PHONE_REQUIRED') {
        form.setFields([{ name: 'phone', errors: [getErrorDetails(err)[0]?.message || 'Vui lòng nhập số điện thoại'] }]);
      } else if (code === 'EMAIL_NOT_VERIFIED' || code === 'PHONE_NOT_VERIFIED') {
        refreshUser().catch(() => {});
        message.error(getErrorMessage(err));
      } else message.error(getErrorMessage(err, 'Không nộp được đơn ứng tuyển'));
      if (code === 'DUPLICATE_APPLICATION' || code === 'JOB_NOT_OPEN') {
        queryClient.invalidateQueries({ queryKey: ['job', job.id] });
        onClose();
      }
    },
  });

  const resendEmail = async () => {
    setResending(true);
    try {
      await resendVerification();
      message.success('Đã gửi lại thư xác minh, vui lòng kiểm tra hộp thư');
    } catch (err) {
      message.error(getErrorMessage(err, 'Không gửi được thư xác minh'));
    } finally {
      setResending(false);
    }
  };

  const downloadCv = async () => {
    try {
      downloadBlob(await downloadMyCv(), cv?.originalName || 'cv');
    } catch (err) {
      message.error(getErrorMessage(err, 'Không tải được CV'));
    }
  };

  return (
    <Modal
      title={`Ứng tuyển: ${job.title}`}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Nộp đơn"
      cancelText="Hủy"
      okButtonProps={{ disabled: needsCv || !agreed || emailBlocked || otpBlocked, loading: mutation.isPending }}
      confirmLoading={mutation.isPending}
      afterOpenChange={(isOpen) => {
        // Thư viết từ khối Công cụ AI ở trang tin: điền sẵn khi hộp thoại mở
        if (isOpen && coverLetterDraft) form.setFieldValue('coverLetter', coverLetterDraft);
      }}
      destroyOnHidden
      afterClose={() => {
        setCvRequired(false);
        setAgreed(false);
      }}
      width={560}
      className="apply-dialog"
    >
      <div className="apply-dialog__section">
        <span className="label">1. CV gửi đi</span>
        {needsCv ? (
          <Alert
            type="warning"
            showIcon={false}
            message="Bạn cần tải CV lên và chờ phân tích xong trước khi ứng tuyển"
            action={
              <Link to="/candidate/profile">
                <Button size="small" type="primary">
                  Tải CV
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="cv-choice" role="radiogroup" aria-label="CV gửi đi">
            <div className="cv-choice__item cv-choice__item--on" role="radio" aria-checked="true">
              <span className="cv-choice__dot" aria-hidden="true" />
              <div className="cv-choice__body">
                <strong>{cv?.originalName || 'CV trong hồ sơ'}</strong>
                <span className="cv-choice__meta">
                  {[cv?.uploadedAt && `Tải lên ${formatDate(cv.uploadedAt)}`, formatBytes(cv?.size), cv?.aiConfidence != null && `AI đọc chắc chắn ${Math.round(cv.aiConfidence * 100)}%`]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className="cv-choice__links">
                  {cv?.originalName && (
                    <Button type="link" size="small" onClick={downloadCv}>
                      Xem CV
                    </Button>
                  )}
                  <Link to="/candidate/profile">Cập nhật CV trong hồ sơ</Link>
                </span>
              </div>
            </div>
            <p className="form-note" style={{ margin: '8px 0 0' }}>
              Hệ thống gửi CV đã phân tích kèm kỹ năng và kinh nghiệm trong hồ sơ tại thời điểm bạn nộp.
            </p>
          </div>
        )}
      </div>

      {emailBlocked && (
        <Alert
          type="warning"
          showIcon={false}
          style={{ marginBottom: 16 }}
          message={`Email ${user?.email} chưa được xác minh. Hãy xác minh email trước khi nộp đơn.`}
          action={
            <Button size="small" onClick={resendEmail} loading={resending}>
              Gửi lại thư
            </Button>
          }
        />
      )}

      <Form form={form} layout="vertical" onFinish={(v) => mutation.mutate(v)} className="apply-dialog__section" initialValues={{ phone: '' }}>
        <span className="label">2. Số điện thoại liên hệ</span>
        {hasPhone ? (
          <p className="apply-phone">
            <strong className="num">{user.phone}</strong>
            <span className="muted"> · Nhà tuyển dụng của tin này thấy số khi bạn nộp đơn. </span>
            <Link to="/candidate/profile">Đổi số</Link>
          </p>
        ) : limits.requirePhoneOtp ? null : (
          <Form.Item
            name="phone"
            rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập số điện thoại để nhà tuyển dụng liên hệ' }, phoneRule]}
            extra="Số được lưu vào hồ sơ của bạn. Chỉ nhà tuyển dụng của tin bạn đã nộp đơn mới thấy số này."
            style={{ margin: '8px 0 0' }}
          >
            <Input inputMode="tel" autoComplete="tel" placeholder="Ví dụ: 0912 345 678" />
          </Form.Item>
        )}
        {limits.requirePhoneOtp && (
          <div style={{ marginTop: 10 }}>
            {user?.phoneVerified ? (
              <span className="muted">Số điện thoại đã được xác minh.</span>
            ) : (
              <>
                <p className="form-note" style={{ margin: '0 0 8px' }}>
                  Cần xác minh số điện thoại bằng mã OTP trước khi nộp đơn.
                </p>
                <PhoneVerifyBox />
              </>
            )}
          </div>
        )}
        <div className="apply-letter-head">
          <span className="label">3. Thư giới thiệu</span>
          <Button size="small" onClick={() => setLetterOpen(true)}>
            Viết thư bằng AI
          </Button>
        </div>
        <Form.Item name="coverLetter" rules={[{ max: 5000, message: 'Thư giới thiệu tối đa 5000 ký tự' }]} style={{ margin: '8px 0 0' }}>
          <Input.TextArea rows={5} showCount maxLength={5000} placeholder="Vài dòng về bản thân và lý do bạn hợp với vị trí này (không bắt buộc)" />
        </Form.Item>
      </Form>
      <CoverLetterDialog
        job={job}
        open={letterOpen}
        onClose={() => setLetterOpen(false)}
        onInsert={(text) => form.setFieldValue('coverLetter', text)}
      />

      <div className="apply-dialog__section">
        <span className="label">4. Xác nhận</span>
        <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 8 }}>
          Tôi xác nhận thông tin trong CV là đúng và đồng ý gửi hồ sơ cho {company}.
        </Checkbox>
      </div>
    </Modal>
  );
}
