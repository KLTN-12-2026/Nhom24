import { Alert, App, Button, Input } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { sendPhoneOtp, setPhone, startFirebasePhone, verifyFirebasePhone, verifyPhoneOtp } from '../api/auth';
import { getErrorMessage } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import useEnums from '../hooks/useEnums';
import { getFirebaseAuth } from '../lib/firebase';
import { firebaseErrorMessage } from '../utils/firebasePhoneErrors';
import { PHONE_ERROR, normalizePhone } from '../utils/phone';

const RESEND_SECONDS = 60;

/**
 * Hai chế độ (backend báo qua limits.phoneVerifyProvider): `otp` (backend gửi mã) và `firebase` (Firebase Phone Auth:
 * reCAPTCHA vô hình → Firebase gửi SMS → nhập mã → gửi ID token cho backend kiểm tra).
 * Luồng OTP: nhập số (nếu chưa có) → gửi mã 6 số → nhập mã. Mã có hiệu lực 5 phút, tối đa 5 lần thử.
 * `onVerified` được gọi sau khi backend xác nhận và AuthContext đã cập nhật phoneVerified.
 */
export default function PhoneVerifyBox({ onVerified }) {
  const { user, refreshUser } = useAuth();
  const { message } = App.useApp();
  const { limits } = useEnums();
  const firebaseMode = limits.phoneVerifyProvider === 'firebase';
  const confirmation = useRef(null); // kết quả signInWithPhoneNumber, giữ để xác nhận mã
  const recaptcha = useRef(null);
  const [phone, setPhoneValue] = useState(user?.phone || '');
  const [phoneError, setPhoneError] = useState(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  useEffect(() => () => recaptcha.current?.clear?.(), []);

  const sendFirebase = async (normalized) => {
    let quota = null;
    try {
      if (normalized !== user?.phone) await setPhone(normalized);
      quota = await startFirebasePhone(); // xin phép: backend đếm hạn mức trước mỗi SMS
      if (quota.alreadyVerified) {
        await refreshUser();
        onVerified?.();
        return;
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Không gửi được mã xác minh'));
      return;
    }
    setWait(quota.resendAfterSeconds || RESEND_SECONDS); // hạn mức đã bị tính, đếm ngược kể cả khi Firebase báo lỗi
    try {
      const [{ RecaptchaVerifier, signInWithPhoneNumber }, auth] = await Promise.all([import('firebase/auth'), getFirebaseAuth()]);
      recaptcha.current?.clear?.();
      recaptcha.current = new RecaptchaVerifier(auth, 'phone-verify-recaptcha', { size: 'invisible' });
      confirmation.current = await signInWithPhoneNumber(auth, `+84${normalized.slice(1)}`, recaptcha.current);
      setSent(true);
      setCode('');
      message.success(`Đã gửi mã tới ${normalized}`);
    } catch (err) {
      confirmation.current = null;
      recaptcha.current?.clear?.();
      recaptcha.current = null;
      setError(firebaseErrorMessage(err, 'send')); // không báo "Đã gửi mã" khi gửi lỗi
    }
  };

  const verifyFirebase = async () => {
    let idToken;
    try {
      if (!confirmation.current) throw Object.assign(new Error('no-confirmation'), { code: 'auth/session-expired' });
      const credential = await confirmation.current.confirm(code.trim());
      idToken = await credential.user.getIdToken();
      getFirebaseAuth().signOut().catch(() => {}); // chỉ dùng Firebase để chứng minh số, không giữ phiên
    } catch (err) {
      setError(firebaseErrorMessage(err, 'confirm'));
      return false;
    }
    await verifyFirebasePhone(idToken);
    return true;
  };

  const send = async () => {
    setError(null);
    setPhoneError(null);
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setPhoneError(PHONE_ERROR);
      return;
    }
    setBusy(true);
    if (firebaseMode) {
      await sendFirebase(normalized);
      setBusy(false);
      return;
    }
    try {
      if (normalized !== user?.phone) await setPhone(normalized);
      await sendPhoneOtp();
      await refreshUser();
      setSent(true);
      setCode('');
      setWait(RESEND_SECONDS);
      message.success(`Đã gửi mã tới ${normalized}`);
    } catch (err) {
      setError(getErrorMessage(err, 'Không gửi được mã xác minh'));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError(null);
    setBusy(true);
    try {
      if (firebaseMode) {
        if (!(await verifyFirebase())) return;
      } else {
        await verifyPhoneOtp(code.trim());
      }
      await refreshUser();
      message.success('Đã xác minh số điện thoại');
      onVerified?.();
    } catch (err) {
      setError(getErrorMessage(err, 'Mã không đúng'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="otp-box">
      <label className="otp-box__label" htmlFor="otp-phone">
        Số điện thoại
      </label>
      <div id="phone-verify-recaptcha" />
      <div className="otp-box__row">
        <Input
          id="otp-phone"
          value={phone}
          onChange={(e) => setPhoneValue(e.target.value)}
          placeholder="Ví dụ: 0912 345 678"
          inputMode="tel"
          autoComplete="tel"
          status={phoneError ? 'error' : undefined}
          disabled={busy}
        />
        <Button onClick={send} loading={busy && !sent} disabled={wait > 0}>
          {sent ? (wait > 0 ? `Gửi lại sau ${wait}s` : 'Gửi lại mã') : 'Gửi mã'}
        </Button>
      </div>
      {phoneError && <p className="otp-box__error">{phoneError}</p>}
      {sent && (
        <>
          <label className="otp-box__label" htmlFor="otp-code">
            Mã xác minh 6 số
          </label>
          <div className="otp-box__row">
            <Input
              id="otp-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="______"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              onPressEnter={() => code.length === 6 && verify()}
              className="otp-box__code"
            />
            <Button type="primary" onClick={verify} loading={busy} disabled={code.length !== 6}>
              Xác minh
            </Button>
          </div>
          <p className="form-note" style={{ margin: '6px 0 0' }}>
            {firebaseMode ? 'Mã gồm 6 số gửi qua SMS. Nếu quá lâu chưa nhận được, hãy chờ hết đếm ngược rồi gửi lại.' : 'Mã có hiệu lực 5 phút, bạn được thử tối đa 5 lần.'}
          </p>
        </>
      )}
      {error && <Alert type="error" showIcon={false} message={error} style={{ marginTop: 10 }} />}
    </div>
  );
}
