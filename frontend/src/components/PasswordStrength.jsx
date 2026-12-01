import { evaluatePassword } from '../utils/password';

// Thanh gợi ý độ mạnh mật khẩu đặt dưới ô nhập; chỉ là gợi ý, quy tắc bắt buộc nằm ở rules của Form.Item
export default function PasswordStrength({ value }) {
  const s = evaluatePassword(value);
  return (
    <div className={`pw-strength pw-strength--${s.tone}`} aria-live="polite">
      <div className="pw-strength__bar" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <span key={n} className={n <= s.level ? 'is-on' : undefined} />
        ))}
      </div>
      <div className="pw-strength__text">
        {s.empty ? (
          'Tối thiểu 8 ký tự, gồm cả chữ cái và chữ số.'
        ) : (
          <>
            <strong>Độ mạnh: {s.label}.</strong>{' '}
            {s.missing.length > 0
              ? `Còn thiếu ${s.missing.join(', ')}.`
              : s.tips.length > 0
                ? `Mạnh hơn nếu ${s.tips.join(', ')}.`
                : 'Mật khẩu tốt.'}
          </>
        )}
      </div>
    </div>
  );
}
