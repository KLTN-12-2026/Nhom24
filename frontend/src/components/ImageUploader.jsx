import { DeleteOutlined, UploadOutlined } from '@ant-design/icons';
import { Alert, App, Button, Modal, Popconfirm, Slider, Upload } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../api/axios';
import { mediaUrl } from '../api/media';

const ACCEPT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_ZOOM = 4;
const MIN_SIDE = 64;
const MIN_COVER_WIDTH = 600;

// Mỗi loại ảnh: tỉ lệ khung, cách đặt ảnh (cover: lấp đầy khung, contain: nằm gọn trong khung), cỡ xuất và định dạng xuất
const SPECS = {
  avatar: { aspect: 1, fit: 'cover', outW: 512, type: 'image/jpeg', name: 'avatar.jpg', noun: 'ảnh đại diện' },
  logo: { aspect: 1, fit: 'contain', outW: 512, type: 'image/png', name: 'logo.png', noun: 'logo' },
  cover: { aspect: 3, fit: 'cover', outW: 1500, type: 'image/jpeg', name: 'cover.jpg', noun: 'ảnh bìa' },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Kích thước ảnh hiển thị trong khung ở mức thu phóng `zoom`
function layout(img, frame, spec, zoom) {
  const ratioW = frame.w / img.w;
  const ratioH = frame.h / img.h;
  const scale = (spec.fit === 'cover' ? Math.max(ratioW, ratioH) : Math.min(ratioW, ratioH)) * zoom;
  return { w: img.w * scale, h: img.h * scale };
}

// Giữ ảnh không để hở mép khung (khi ảnh lớn hơn khung); ảnh nhỏ hơn khung thì căn giữa
function clampOffset(offset, shown, frame) {
  const maxX = Math.max(0, (shown.w - frame.w) / 2);
  const maxY = Math.max(0, (shown.h - frame.h) / 2);
  return { x: clamp(offset.x, -maxX, maxX), y: clamp(offset.y, -maxY, maxY) };
}

function CropFrame({ src, kind, spec, onReady, onError, zoom, offset, setOffset, img, setImg }) {
  const boxRef = useRef(null);
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  const drag = useRef(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => setFrame({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shown = img && frame.w ? layout(img, frame, spec, zoom) : null;
  const pos = shown ? clampOffset(offset, shown, frame) : { x: 0, y: 0 };

  useEffect(() => {
    onReady?.(shown ? { frame, shown, pos } : null);
  });

  const move = (dx, dy) => shown && setOffset(clampOffset({ x: pos.x + dx, y: pos.y + dy }, shown, frame));

  const onKeyDown = (e) => {
    const step = e.shiftKey ? 30 : 10;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (delta) {
      e.preventDefault();
      move(...delta);
    }
  };

  return (
    <div
      ref={boxRef}
      className={`crop crop--${kind}`}
      style={{ aspectRatio: String(spec.aspect) }}
      tabIndex={0}
      role="application"
      aria-label={`Khung cắt ${spec.noun}. Kéo ảnh hoặc dùng phím mũi tên để chọn vùng hiển thị`}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        move(e.clientX - drag.current.x, e.clientY - drag.current.y);
        drag.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        onLoad={(e) => setImg({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight, el: e.currentTarget })}
        onError={onError}
        style={
          shown
            ? { width: shown.w, height: shown.h, left: (frame.w - shown.w) / 2 + pos.x, top: (frame.h - shown.h) / 2 + pos.y }
            : { visibility: 'hidden' }
        }
      />
    </div>
  );
}

// Vẽ vùng đang thấy trong khung ra canvas đúng cỡ xuất rồi đóng gói thành Blob; nếu quá dung lượng thì giảm chất lượng JPEG
async function renderCrop(img, geometry, spec, maxBytes) {
  const outW = spec.outW;
  const outH = Math.round(outW / spec.aspect);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (spec.type === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
  }
  const k = outW / geometry.frame.w;
  const { shown, pos, frame } = geometry;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img.el, ((frame.w - shown.w) / 2 + pos.x) * k, ((frame.h - shown.h) / 2 + pos.y) * k, shown.w * k, shown.h * k);

  const toBlob = (quality) => new Promise((resolve) => canvas.toBlob(resolve, spec.type, quality));
  for (const quality of spec.type === 'image/jpeg' ? [0.92, 0.8, 0.65] : [undefined]) {
    const blob = await toBlob(quality);
    if (blob && blob.size <= maxBytes) return new File([blob], spec.name, { type: spec.type });
  }
  return null;
}

function CropDialog({ file, kind, spec, maxMb, onCancel, onConfirm }) {
  const [src, setSrc] = useState(null);
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(null);
  const geometry = useRef(null);

  useEffect(() => {
    if (!file) return undefined;
    const url = URL.createObjectURL(file);
    setSrc(url);
    setImg(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setLoadError(false);
    setProblem(null);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const tooSmall = img && (Math.min(img.w, img.h) < MIN_SIDE || (kind === 'cover' && img.w < MIN_COVER_WIDTH));
  const sizeMessage =
    kind === 'cover' && img?.w < MIN_COVER_WIDTH
      ? `Ảnh bìa quá hẹp, chiều rộng cần ít nhất ${MIN_COVER_WIDTH}px`
      : `Ảnh quá nhỏ, mỗi cạnh cần ít nhất ${MIN_SIDE}px`;

  const confirm = async () => {
    if (!geometry.current || !img) return;
    setSaving(true);
    setProblem(null);
    try {
      const blob = await renderCrop(img, geometry.current, spec, maxMb * 1024 * 1024);
      if (!blob) {
        setProblem(`Ảnh sau khi cắt vẫn lớn hơn ${maxMb}MB, vui lòng chọn ảnh nhỏ hơn`);
      } else {
        await onConfirm(blob);
      }
    } catch (err) {
      setProblem(getErrorMessage(err, `Không tải được ${spec.noun}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={!!file}
      title={`Cắt ${spec.noun}`}
      okText="Dùng ảnh này"
      cancelText="Hủy"
      onOk={confirm}
      onCancel={saving ? undefined : onCancel}
      okButtonProps={{ loading: saving, disabled: !img || !!tooSmall || loadError }}
      cancelButtonProps={{ disabled: saving }}
      maskClosable={false}
      destroyOnHidden
      width="min(560px, calc(100vw - 32px))"
    >
      <div className="crop-dialog">
        {loadError ? (
          <Alert type="error" showIcon={false} message="Không đọc được ảnh, file có thể bị hỏng. Vui lòng chọn ảnh khác." />
        ) : (
          <>
            {src && (
              <CropFrame
                src={src}
                kind={kind}
                spec={spec}
                zoom={zoom}
                offset={offset}
                setOffset={setOffset}
                img={img}
                setImg={setImg}
                onError={() => setLoadError(true)}
                onReady={(g) => {
                  geometry.current = g;
                }}
              />
            )}
            <p className="form-note">
              Kéo ảnh để chọn vùng hiển thị
              {spec.fit === 'contain' ? '. Logo được giữ nguyên tỉ lệ, phần thừa để trống.' : '.'} Khung bên trên chính là phần ảnh sẽ
              được lưu.
            </p>
            <label className="crop-dialog__zoom">
              <span>Thu phóng</span>
              <Slider
                min={1}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                onChange={setZoom}
                tooltip={{ formatter: (v) => `${Math.round(v * 100)}%` }}
                aria-label="Thu phóng ảnh"
              />
            </label>
          </>
        )}
        {tooSmall && <Alert type="warning" showIcon={false} message={sizeMessage} />}
        {problem && <Alert type="error" showIcon={false} message={problem} />}
      </div>
    </Modal>
  );
}

/**
 * Tải ảnh lên có xem trước và cắt đúng tỉ lệ (logo 1:1, ảnh đại diện 1:1, ảnh bìa 3:1).
 * `kind`: avatar | logo | cover. `value`: đường dẫn ảnh hiện có (vd `logos/x.webp`). `onUpload(file)` và `onRemove()` trả Promise.
 * Kiểm tra loại và dung lượng ở đây chỉ để báo lỗi sớm; backend vẫn kiểm tra lại magic bytes và xử lý ảnh.
 */
export default function ImageUploader({ kind, value, onUpload, onRemove, maxMb = 2, placeholder, disabled }) {
  const spec = SPECS[kind];
  const { message } = App.useApp();
  const [pending, setPending] = useState(null);
  const [removing, setRemoving] = useState(false);

  const beforeUpload = useCallback(
    (file) => {
      if (!ACCEPT_TYPES.includes(file.type)) {
        message.error('Chỉ chấp nhận ảnh JPG, PNG hoặc WEBP');
      } else if (file.size > maxMb * 1024 * 1024) {
        message.error(`Ảnh quá lớn, tối đa ${maxMb}MB`);
      } else {
        setPending(file);
      }
      return false; // không để antd tự gửi
    },
    [maxMb, message],
  );

  const confirm = async (blob) => {
    await onUpload(blob);
    setPending(null);
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await onRemove();
    } catch (err) {
      message.error(getErrorMessage(err, `Không xóa được ${spec.noun}`));
    } finally {
      setRemoving(false);
    }
  };

  const src = mediaUrl(value);
  return (
    <div className="img-up">
      <div className={`img-up__preview img-up__preview--${kind}`}>
        {src ? <img src={src} alt={`Xem trước ${spec.noun}`} /> : placeholder}
      </div>
      <div className="img-up__actions">
        <Upload accept=".jpg,.jpeg,.png,.webp" showUploadList={false} beforeUpload={beforeUpload} disabled={disabled}>
          <Button icon={<UploadOutlined />} disabled={disabled}>
            {value ? 'Đổi ảnh' : 'Tải ảnh lên'}
          </Button>
        </Upload>
        {value && (
          <Popconfirm title={`Xóa ${spec.noun}?`} okText="Xóa" cancelText="Hủy" okButtonProps={{ danger: true }} onConfirm={remove}>
            <Button icon={<DeleteOutlined />} loading={removing} disabled={disabled}>
              Xóa
            </Button>
          </Popconfirm>
        )}
      </div>
      <CropDialog file={pending} kind={kind} spec={spec} maxMb={maxMb} onCancel={() => setPending(null)} onConfirm={confirm} />
    </div>
  );
}
