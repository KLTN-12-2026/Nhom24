import { Button, Popover } from 'antd';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { mediaUrl } from '../api/media';
import { useAuth } from '../context/AuthContext';
import { useAiUsage } from '../hooks/useCharge';
import usePopoverFocus from '../hooks/usePopoverFocus';
import { ROLE_LABEL } from '../constants';

function useAccountActions() {
  const { logout, role } = useAuth();
  const navigate = useNavigate();
  return {
    openAccount: () => navigate('/account'),
    signOut: async () => {
      await logout();
      // v1.18: admin quay về cổng đăng nhập riêng của mình
      navigate(role === 'admin' ? '/admin/login' : '/login', { replace: true });
    },
  };
}

// Số dư điểm của ứng viên (v1.25), dùng chung một truy vấn với bộ đếm lượt AI nên luôn cập nhật sau mỗi lần dùng
function WalletBalance({ onNavigate }) {
  const { role } = useAuth();
  const { data } = useAiUsage({ enabled: role === 'candidate' });
  if (role !== 'candidate' || !data) return null;
  return (
    <Link to="/candidate/wallet" className="wallet-balance" onClick={onNavigate} aria-label={`Ví điểm: ${data.balance ?? 0} điểm`}>
      <span className="wallet-balance__label">Ví điểm</span>
      <strong className="num">{data.balance ?? 0} điểm</strong>
    </Link>
  );
}

// Khối tài khoản ở chân sidebar: tên, vai trò, hai thao tác
export function AccountBlock() {
  const { user } = useAuth();
  const { openAccount, signOut } = useAccountActions();
  return (
    <div className="shell__account">
      {user?.avatarPath && <img className="shell__account-avatar" src={mediaUrl(user.avatarPath)} alt="" width={40} height={40} decoding="async" />}
      <div className="shell__account-name">{user?.fullName}</div>
      <div className="muted" style={{ fontSize: 13 }}>
        {ROLE_LABEL[user?.role]}
      </div>
      <WalletBalance />
      <div className="shell__account-actions">
        <button type="button" onClick={openAccount}>
          Tài khoản
        </button>
        <button type="button" onClick={signOut}>
          Đăng xuất
        </button>
      </div>
    </div>
  );
}

// Menu tài khoản dạng popover, dùng ở header công khai
export default function UserMenu() {
  const { user } = useAuth();
  const { openAccount, signOut } = useAccountActions();
  const [open, setOpen] = useState(false);
  const { triggerRef, popoverProps, panelProps } = usePopoverFocus(setOpen);

  const content = (
    <div className="account-pop" role="group" aria-label="Menu tài khoản" {...panelProps}>
      <div className="account-pop__who">
        <strong>{user?.fullName}</strong>
        <span className="muted">{ROLE_LABEL[user?.role]}</span>
      </div>
      <WalletBalance onNavigate={() => setOpen(false)} />
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          openAccount();
        }}
      >
        Tài khoản
      </button>
      <button
        type="button"
        className="account-pop__danger"
        onClick={() => {
          setOpen(false);
          signOut();
        }}
      >
        Đăng xuất
      </button>
    </div>
  );

  return (
    <Popover trigger="click" placement="bottomRight" arrow={false} open={open} onOpenChange={setOpen} content={content} styles={{ body: { padding: 0 } }} {...popoverProps}>
      <Button ref={triggerRef} type="text" aria-label={`Tài khoản của ${user?.fullName || 'bạn'}`} aria-haspopup="true" aria-expanded={open} style={{ fontWeight: 600 }}>
        <span className="user-name">{user?.fullName}</span>
        {user?.avatarPath ? (
          <img className="user-avatar" src={mediaUrl(user.avatarPath)} alt="" width={28} height={28} decoding="async" />
        ) : (
          <span className="user-initial" aria-hidden="true">
            {(user?.fullName || '?').trim().slice(0, 1).toUpperCase()}
          </span>
        )}
      </Button>
    </Popover>
  );
}
