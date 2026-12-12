import { DeleteOutlined, DownloadOutlined, EyeOutlined, RobotOutlined, SyncOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Descriptions, Flex, Popconfirm, Space, Typography, Upload } from 'antd';
import { useMutation } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import { applyParsedCv, deleteCv, downloadMyCv, getParsedCv, reparseCv, uploadCv } from '../../api/candidates';
import Chip, { ChipList } from '../../components/Chip';
import { educationText, formatBytes, formatDateTime } from '../../components/jobFormat';
import { JOB_CATEGORY_LABEL, LEVEL_LABEL } from '../../constants';
import useEnums from '../../hooks/useEnums';

const ACCEPT_EXT = /\.(pdf|docx)$/i;

const STATUS_TAG = {
  done: <Chip tone="accent">Đã phân tích</Chip>,
  processing: (
    <Chip tone="warn" icon={<SyncOutlined spin />}>
      Đang phân tích
    </Chip>
  ),
  failed: <Chip tone="danger">Phân tích lỗi</Chip>,
  none: <Chip>Chưa có CV</Chip>,
};

const fileKind = (name = '') => (/\.docx$/i.test(name) ? 'DOCX' : 'PDF');

const PARSE_STEPS = ['Đọc nội dung CV', 'AI phân tích kỹ năng, kinh nghiệm', 'Hoàn tất hồ sơ'];

// Thao tác mất khoảng 20 giây: thanh tiến trình giả lập tăng dần tới 95% và đổi lời nhắc theo thời gian
function ParseProgress({ title }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setElapsed((s) => s + 0.5), 500);
    return () => clearInterval(t);
  }, []);
  const percent = Math.min(95, Math.round((1 - Math.exp(-elapsed / 12)) * 100));
  const stepIndex = elapsed < 4 ? 0 : elapsed < 22 ? 1 : 2;
  const hint =
    stepIndex === 2 ? 'Sắp xong. CV dài có thể mất thêm vài giây.' : 'Quá trình này có thể mất tới 1 phút, vui lòng không đóng trang.';

  return (
    <div className="parse-card" role="status" aria-live="polite">
      <p className="parse-card__title">{title}</p>
      <p className="parse-card__text">{hint}</p>
      <span className="bar bar--lg" aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
      </span>
      <ol className="steps-inline">
        {PARSE_STEPS.map((label, i) => (
          <li key={label} className={i < stepIndex ? 'is-done' : i === stepIndex ? 'is-active' : undefined}>
            {label}
          </li>
        ))}
      </ol>
    </div>
  );
}

function AiResult({ parsed, onApply, applying, onClose, onUseName }) {
  const lines = (list, render) => (list?.length ? list.map(render) : <Typography.Text type="secondary">Không có</Typography.Text>);
  return (
    <Card
      type="inner"
      style={{ marginTop: 16 }}
      title={
        <Space wrap>
          Kết quả AI phân tích CV
          {parsed.confidence != null && <Chip tone="accent">Độ tin cậy {Math.round(parsed.confidence * 100)}%</Chip>}
        </Space>
      }
      extra={<Button type="text" size="small" onClick={onClose}>Đóng</Button>}
    >
      <Alert
        type="success"
        style={{ marginBottom: 12 }}
        message="Các ô còn trống trong hồ sơ đã được điền sẵn từ CV"
        description="Xem lại bên dưới, sửa trực tiếp ở biểu mẫu hồ sơ rồi bấm Lưu hồ sơ. Nếu muốn thay thế dữ liệu hiện có bằng kết quả phân tích này, bấm Áp dụng kết quả phân tích."
      />
      {parsed.warnings?.length > 0 && (
        <Alert type="warning" style={{ marginBottom: 12 }} message="AI lưu ý" description={parsed.warnings.join('; ')} />
      )}
      <Descriptions size="small" column={{ xs: 1, md: 2 }} bordered>
        <Descriptions.Item label="Họ tên">
          {parsed.fullName ? (
            <Space wrap>
              {parsed.fullName}
              <Button size="small" onClick={() => onUseName(parsed.fullName)}>
                Dùng tên này
              </Button>
            </Space>
          ) : (
            '—'
          )}
        </Descriptions.Item>
        <Descriptions.Item label="Email">{parsed.email || '—'}</Descriptions.Item>
        <Descriptions.Item label="Điện thoại">{parsed.phone || '—'}</Descriptions.Item>
        <Descriptions.Item label="Ngày sinh">{parsed.dateOfBirth ? dayjs(parsed.dateOfBirth).format('DD/MM/YYYY') : '—'}</Descriptions.Item>
        <Descriptions.Item label="Nơi ở">{parsed.location || '—'}</Descriptions.Item>
        <Descriptions.Item label="Số năm kinh nghiệm">{parsed.totalYearsExperience ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="Học vấn cao nhất">{educationText(parsed.highestEducation)}</Descriptions.Item>
        <Descriptions.Item label="Lĩnh vực chính">{JOB_CATEGORY_LABEL[parsed.primaryField] || '—'}</Descriptions.Item>
        <Descriptions.Item label="Cấp bậc">{LEVEL_LABEL[parsed.seniority] || '—'}</Descriptions.Item>
        <Descriptions.Item label="Tóm tắt" span="filled">
          {parsed.summary || '—'}
        </Descriptions.Item>
        <Descriptions.Item label="Kỹ năng" span="filled">
          <ChipList>
            {lines(parsed.skills, (s) => (
              <Chip key={s.normalized || s.name} tone="accent">
                {s.name}
              </Chip>
            ))}
          </ChipList>
        </Descriptions.Item>
        <Descriptions.Item label="Kinh nghiệm" span="filled">
          {lines(parsed.experiences, (e, i) => (
            <div key={i}>
              <strong>{e.title || 'Chưa rõ chức danh'}</strong>
              {e.company ? ` · ${e.company}` : ''}
              <Typography.Text type="secondary">
                {' '}
                ({e.startDate || '?'} - {e.isCurrent ? 'nay' : e.endDate || '?'})
              </Typography.Text>
            </div>
          ))}
        </Descriptions.Item>
        <Descriptions.Item label="Học vấn" span="filled">
          {lines(parsed.educations, (e, i) => (
            <div key={i}>
              <strong>{e.school || 'Chưa rõ trường'}</strong>
              {e.major ? ` · ${e.major}` : ''}
              <Typography.Text type="secondary"> ({educationText(e.degree)})</Typography.Text>
            </div>
          ))}
        </Descriptions.Item>
      </Descriptions>
      <Flex justify="flex-end" style={{ marginTop: 12 }}>
        <Popconfirm
          title="Áp dụng kết quả phân tích vào hồ sơ?"
          description="Dùng kết quả đã lưu (không phân tích lại CV) để thay thế các trường AI đọc được. Thay đổi chưa lưu trong biểu mẫu sẽ mất."
          okText="Áp dụng"
          cancelText="Hủy"
          onConfirm={onApply}
        >
          <Button type="primary" icon={<RobotOutlined />} loading={applying}>
            Áp dụng kết quả phân tích
          </Button>
        </Popconfirm>
      </Flex>
    </Card>
  );
}

// profile: dữ liệu GET /candidates/me. onProfileChanged: tải lại hồ sơ + đưa vào biểu mẫu. isFormDirty: biểu mẫu có thay đổi chưa lưu
// onUseName: điền họ tên đọc từ CV vào biểu mẫu (không tự lưu)
export default function CvSection({ profile, onProfileChanged, isFormDirty, onUseName }) {
  const { message, modal } = App.useApp();
  const { limits } = useEnums();
  const maxCvMb = limits.maxCvSizeMb;
  const [aiResult, setAiResult] = useState(null);
  const [error, setError] = useState(null);
  const cv = profile.cv || { parseStatus: 'none' };
  const status = cv.parseStatus || 'none';
  const downloading = useRef(false);

  const onError = (err) => {
    setError({ code: getErrorCode(err), message: getErrorMessage(err, 'Không phân tích được CV') });
  };
  const onDone = async (data, text) => {
    setError(null);
    setAiResult(data.parsed);
    await onProfileChanged();
    message.success(text);
  };

  const upload = useMutation({ mutationFn: uploadCv, onSuccess: (d) => onDone(d, 'Đã tải lên và phân tích CV'), onError });
  const reparse = useMutation({
    mutationFn: () => reparseCv(),
    onSuccess: (d) => onDone(d, 'Đã phân tích lại CV'),
    onError,
  });
  // v1.6: dùng kết quả đã lưu, không gọi LLM
  const apply = useMutation({
    mutationFn: () => applyParsedCv({ overwrite: true }),
    onSuccess: (d) => onDone(d, 'Đã áp dụng kết quả phân tích vào hồ sơ'),
    onError,
  });
  const view = useMutation({
    mutationFn: getParsedCv,
    onSuccess: (d) => {
      setError(null);
      setAiResult(d.parsed);
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: deleteCv,
    onSuccess: async () => {
      setAiResult(null);
      setError(null);
      await onProfileChanged();
      message.success('Đã xóa CV');
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không xóa được CV')),
  });

  const busy = upload.isPending || reparse.isPending;
  const working = busy || apply.isPending || view.isPending;

  // Tải CV hoặc phân tích lại làm hồ sơ nạp lại từ server: hỏi trước nếu đang có chỉnh sửa chưa lưu
  const guard = (run) => {
    if (!isFormDirty()) return run();
    modal.confirm({
      title: 'Bạn có thay đổi chưa lưu',
      content: 'Sau khi phân tích CV, biểu mẫu sẽ được nạp lại từ hồ sơ và các thay đổi chưa lưu sẽ mất. Tiếp tục?',
      okText: 'Tiếp tục',
      cancelText: 'Hủy',
      onOk: run,
    });
    return undefined;
  };

  const beforeUpload = (file) => {
    if (!ACCEPT_EXT.test(file.name)) {
      message.error('Chỉ chấp nhận file PDF hoặc DOCX');
    } else if (file.size > maxCvMb * 1024 * 1024) {
      message.error(`File quá lớn, tối đa ${maxCvMb}MB`);
    } else {
      guard(() => {
        setAiResult(null);
        setError(null);
        upload.mutate(file);
      });
    }
    return false; // không để antd tự upload
  };

  const download = async () => {
    if (downloading.current) return;
    downloading.current = true;
    try {
      const blob = await downloadMyCv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = cv.originalName || 'cv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      message.error('Không tải được CV (có thể file không còn trên máy chủ)');
    } finally {
      downloading.current = false;
    }
  };

  const hasCv = status !== 'none' || !!cv.originalName;

  return (
    <Card title="CV của bạn" extra={STATUS_TAG[status]}>
      {hasCv && (
        <Flex justify="space-between" align="center" wrap="wrap" gap={8} style={{ marginBottom: 16 }}>
          <div className="file-row">
            <span className="file-badge" aria-hidden="true">
              {fileKind(cv.originalName)}
            </span>
            <div>
              <span className="file-row__name">{cv.originalName || 'CV'}</span>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  {[formatBytes(cv.size), cv.uploadedAt && `tải lên ${formatDateTime(cv.uploadedAt)}`, cv.aiConfidence != null && `độ tin cậy AI ${Math.round(cv.aiConfidence * 100)}%`]
                    .filter(Boolean)
                    .join(' · ')}
                </Typography.Text>
              </div>
            </div>
          </div>
          <Space wrap>
            {status === 'done' && (
              <Button size="small" icon={<DownloadOutlined />} onClick={download}>
                Tải CV
              </Button>
            )}
            {status === 'done' && !aiResult && (
              <Button size="small" icon={<EyeOutlined />} loading={view.isPending} disabled={working} onClick={() => view.mutate()}>
                Xem kết quả phân tích
              </Button>
            )}
            {(status === 'done' || status === 'failed') && (
              <Button size="small" icon={<SyncOutlined />} disabled={working} onClick={() => guard(() => reparse.mutate())}>
                Phân tích lại
              </Button>
            )}
            <Popconfirm
              title="Xóa CV?"
              description="Bạn sẽ không ứng tuyển được cho đến khi tải CV mới. Nội dung hồ sơ được giữ nguyên."
              okText="Xóa"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
              onConfirm={() => remove.mutate()}
            >
              <Button size="small" danger icon={<DeleteOutlined />} disabled={working} loading={remove.isPending}>
                Xóa CV
              </Button>
            </Popconfirm>
          </Space>
        </Flex>
      )}

      {status === 'failed' && !busy && (
        <Alert
          type="error"
          style={{ marginBottom: 16 }}
          message="Lần phân tích gần nhất bị lỗi"
          description={cv.parseError || 'Vui lòng thử lại hoặc tải lên CV khác.'}
        />
      )}
      {error && !busy && (
        <Alert
          type="error"
          closable
          onClose={() => setError(null)}
          style={{ marginBottom: 16 }}
          message={error.message}
          description={
            error.code === 'CV_REQUIRED'
              ? 'CV này được phân tích trước khi hệ thống lưu kết quả nên chưa có dữ liệu để xem hoặc áp dụng. Hãy bấm "Phân tích lại" để tạo kết quả mới.'
              : error.code === 'RATE_LIMITED'
                ? 'Bạn thao tác với CV/AI quá nhiều trong một giờ. Vui lòng thử lại sau.'
                : error.code === 'CV_UNREADABLE'
              ? 'CV dạng ảnh scan hoặc quá ít chữ chưa được hỗ trợ. Hãy xuất lại CV dạng văn bản (PDF/DOCX).'
              : error.code === 'AI_UNAVAILABLE' || error.code === 'AI_PARSE_FAILED'
                ? 'Nếu CV cũ của bạn đang dùng được thì vẫn được giữ nguyên. Bạn có thể thử lại sau ít phút.'
                : undefined
          }
        />
      )}
      {status === 'processing' && !busy && (
        <Alert type="info" style={{ marginBottom: 16 }} message="CV đang được phân tích, trang sẽ tự cập nhật khi xong." />
      )}

      {upload.isPending && <ParseProgress title="Đang tải lên và phân tích CV bằng AI" />}
      {reparse.isPending && <ParseProgress title="Đang phân tích lại CV bằng AI" />}

      {!busy && (
        <Upload.Dragger
          className="dropzone"
          accept=".pdf,.docx"
          maxCount={1}
          showUploadList={false}
          beforeUpload={beforeUpload}
          disabled={busy}
        >
          <p className="dropzone__title">{hasCv ? 'Tải CV mới để thay thế CV hiện tại' : 'Kéo thả CV vào đây hoặc bấm để chọn tệp'}</p>
          <p className="dropzone__hint">PDF hoặc DOCX, tối đa {maxCvMb}MB. Cần là tệp văn bản, không phải ảnh scan.</p>
        </Upload.Dragger>
      )}

      {aiResult && !busy && (
        <AiResult
          parsed={aiResult}
          applying={apply.isPending}
          onClose={() => setAiResult(null)}
          onApply={() => apply.mutate()}
          onUseName={onUseName}
        />
      )}
    </Card>
  );
}
