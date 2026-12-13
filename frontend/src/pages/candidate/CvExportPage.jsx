import { PrinterOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Segmented, Tooltip } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { getMyProfile } from '../../api/candidates';
import CvSheet, { buildCvData, isCvEmpty } from '../../components/CvSheet';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';

const TEMPLATES = [
  { value: 'classic', label: 'Cổ điển (một cột)' },
  { value: 'modern', label: 'Hiện đại (hai cột)' },
];

const PAGE_WIDTH_PX = 794; // 210mm ở 96dpi

// Thu nhỏ trang A4 vừa chiều rộng khung xem trước (điện thoại không phải cuộn ngang)
function ScaledPage({ children }) {
  const outer = useRef(null);
  const inner = useRef(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const measure = () => {
      setScale(Math.min(1, outer.current.clientWidth / PAGE_WIDTH_PX));
      setHeight(inner.current.offsetHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(outer.current);
    ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={outer} className="cv-stage">
      <div className="cv-stage__page" style={{ height: height * scale, width: PAGE_WIDTH_PX * scale }}>
        <div ref={inner} className="cv-stage__inner" style={{ width: PAGE_WIDTH_PX, transform: `scale(${scale})` }}>
          {children}
        </div>
      </div>
    </div>
  );
}

export default function CvExportPage() {
  usePageMeta('Xuất CV');
  const { user } = useAuth();
  const [template, setTemplate] = useState('classic');
  const [show, setShow] = useState({ email: true, phone: true, photo: true });

  // Chỉ có một nguồn dữ liệu: hồ sơ của chính người đang đăng nhập (route không nhận id)
  const { data: profile, isLoading, isError, error, refetch } = useQuery({ queryKey: ['profile'], queryFn: getMyProfile });
  const data = useMemo(() => (profile ? buildCvData(profile, user) : null), [profile, user]);

  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const toggle = (key) => (e) => setShow((s) => ({ ...s, [key]: e.target.checked }));
  const empty = isCvEmpty(data);

  return (
    <div className="cv-export">
      <PageHeader
        title="Xuất CV"
        subtitle="Tạo CV từ hồ sơ của bạn, in hoặc lưu thành PDF bằng hộp thoại in của trình duyệt"
        extra={
          <Button type="primary" icon={<PrinterOutlined />} onClick={() => window.print()} disabled={empty}>
            In / Lưu PDF
          </Button>
        }
      />

      {empty ? (
        <Alert
          type="info"
          showIcon={false}
          message="Hồ sơ của bạn còn trống"
          description={
            <>
              Hãy điền kinh nghiệm, học vấn và kỹ năng (hoặc tải CV lên để AI điền giúp) ở <Link to="/candidate/profile">Hồ sơ & CV</Link>{' '}
              rồi quay lại đây.
            </>
          }
        />
      ) : (
        <>
          <div className="panel panel--pad cv-controls">
            <div className="cv-controls__group">
              <span className="label">Mẫu CV</span>
              <Segmented value={template} onChange={setTemplate} options={TEMPLATES} />
            </div>
            <div className="cv-controls__group">
              <span className="label">Thông tin hiển thị</span>
              <div className="cv-controls__checks">
                <Checkbox checked={show.email} onChange={toggle('email')}>
                  Email
                </Checkbox>
                <Checkbox checked={show.phone} onChange={toggle('phone')} disabled={!data.phone}>
                  Số điện thoại
                </Checkbox>
                <Tooltip title={data.avatarPath ? null : 'Bạn chưa có ảnh đại diện, tải ở trang Hồ sơ & CV'}>
                  <span>
                    <Checkbox checked={show.photo && !!data.avatarPath} onChange={toggle('photo')} disabled={!data.avatarPath}>
                      Ảnh đại diện
                    </Checkbox>
                  </span>
                </Tooltip>
              </div>
            </div>
          </div>
          <p className="form-note cv-hint">
            Xem trước thu nhỏ, CV dài có thể gồm nhiều trang A4. Khi in, chọn "Lưu dưới dạng PDF", khổ A4 và bật "Đồ họa nền" nếu mẫu hiện đại
            chưa có màu cột bên.
          </p>

          <ScaledPage>
            <CvSheet data={data} template={template} show={show} />
          </ScaledPage>

          {/* Bản dùng để in: nằm trực tiếp dưới <body>, CSS in ẩn mọi thứ khác */}
          {createPortal(
            <div className="cv-print-root" aria-hidden="true">
              <CvSheet data={data} template={template} show={show} />
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  );
}
