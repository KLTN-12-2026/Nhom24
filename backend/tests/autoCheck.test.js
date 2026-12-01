import { describe, expect, it } from 'vitest';
import { checkJobContent, contentFingerprint, isDuplicate, keywordForm } from '../src/modules/jobs/autoCheck.js';

// v1.27 (mục 7.11): bộ kiểm tra tự động là hàm thuần, kiểm thử không cần cơ sở dữ liệu.

const clean = {
  title: 'Backend Developer Node.js',
  description: 'Phát triển API cho hệ thống tuyển dụng bằng Node.js, ASP.NET Core và MongoDB. Làm việc theo nhóm nhỏ.',
  requirements: 'Có ít nhất 2 năm kinh nghiệm, thành thạo Node.js, biết Docker. Đã từng làm việc với Next.js, Vue.js.',
  benefits: 'Thưởng tháng 13, bảo hiểm đầy đủ, nhận lương ngày 5 hằng tháng, ứng lương khi cần.',
  level: 'junior',
  employmentType: 'full-time',
  salary: { min: 15000000, max: 25000000, currency: 'VND', negotiable: false },
};
const check = (overrides = {}, options) => checkJobContent({ ...clean, ...overrides }, options);
const inDescription = (text) => check({ description: `${clean.description} ${text}` });

describe('tin sạch', () => {
  it('không có dấu hiệu nào, kể cả khi nhắc công nghệ có đuôi giống tên miền và số tiền', () => {
    expect(check()).toEqual([]);
    expect(inDescription('Lương 25.000.000 - 35.000.000 - 50.000.000 đồng, nâng lương 2 lần mỗi năm.')).toEqual([]);
    expect(inDescription('Tham gia chạy Facebook Ads và TikTok Shop cho khách hàng, làm telesales cuối tuần.')).toEqual([]);
    expect(inDescription('Thường xuyên cập nhật kiến thức mới. Địa chỉ làm việc: 12 Nguyễn Huệ, Quận 1.')).toEqual([]);
  });
});

describe('số điện thoại', () => {
  it.each([
    ['liền', 'Liên hệ 0912345678 để biết thêm'],
    ['tách bằng khoảng trắng', 'Gọi 0912 345 678'],
    ['tách bằng dấu chấm', 'sdt 0912.345.678'],
    ['tách bằng gạch', 'sdt 091-234-5678'],
    ['mã quốc gia +84', 'Zalo/sdt +84 912 345 678'],
    ['mã quốc gia 84', 'goi 84912345678'],
    ['từng chữ số cách nhau', 'sdt 0 9 1 2 3 4 5 6 7 8'],
    ['đọc bằng chữ', 'sdt không chín một hai ba bốn năm sáu bảy tám'],
    ['đọc bằng chữ không dấu, viết hoa', 'SDT KHONG CHIN MOT HAI BA BON NAM SAU BAY TAM'],
    ['chữ o thay số 0', 'sdt O912345678'],
    ['số bàn', 'Điện thoại bàn 028 3822 1234'],
  ])('bắt số điện thoại %s', (_, text) => {
    expect(inDescription(text)).toContain('phone');
  });

  it('không nhầm khoảng lương, mã số, năm thành số điện thoại', () => {
    expect(inDescription('Lương 25.000.000 - 35.000.000 - 50.000.000')).not.toContain('phone');
    expect(inDescription('Thành lập năm 2010, mã số 0123456789, 200 nhân sự')).not.toContain('phone');
    expect(check({ salary: { min: 1800, max: 3000, currency: 'USD' } })).not.toContain('phone');
  });
});

describe('email và liên kết', () => {
  it.each([
    ['email thường', 'Gửi CV về hr@congty.com'],
    ['có khoảng trắng quanh @', 'Gửi CV về hr @ congty . com'],
    ['viết at / dot', 'Gửi CV về tuyendung at gmail dot com'],
    ['(at) trong ngoặc', 'Gửi CV về tuyendung (at) congty.vn'],
    ['tên nhà cung cấp rời', 'gmail . com là địa chỉ nhận hồ sơ'],
  ])('bắt email %s', (_, text) => {
    expect(inDescription(text)).toContain('email');
  });

  it.each([
    ['http', 'Xem thêm tại https://congty.vn/tuyen-dung'],
    ['www', 'Xem tại www.congty.vn'],
    ['tên miền trần', 'Ứng tuyển tại tuyendung.vn ngay hôm nay'],
    ['tên miền viết dot', 'tuyendung dot com'],
    ['bit.ly', 'Đăng ký tại bit.ly/abc123'],
    ['t.me có khoảng trắng', 'Vào nhóm t . me/viecnhanh'],
    ['zalo.me', 'zalo.me/0912345678'],
  ])('bắt liên kết ngoài %s', (_, text) => {
    expect(inDescription(text)).toContain('external_link');
  });
});

describe('mạng xã hội', () => {
  it.each([
    ['Zalo', 'Kết bạn Zalo để được tư vấn'],
    ['Zalo viết hoa lẫn số', 'kết bạn Z4L0'],
    ['Telegram', 'Nhắn Telegram để nhận việc'],
    ['Facebook kèm lời liên hệ', 'Liên hệ qua Facebook của quản lý'],
    ['@tên tài khoản', 'Nhắn tin @vieclamnhanh nhé'],
    ['Skype chen ký tự', 'add s.k.y.p.e của chị Lan'],
  ])('bắt %s', (_, text) => {
    expect(inDescription(text)).toContain('social');
  });
});

describe('từ khóa lừa đảo và bị cấm: không lách được bằng lỗi chính tả cơ bản', () => {
  it.each([
    'Yêu cầu đặt cọc 500.000đ trước khi nhận việc',
    'dat coc truoc khi nhan viec',
    'ĐẶT   CỌC trước',
    'đ.ặ.t c.ọ.c trước khi vào làm',
    'd a t c o c truoc khi vao lam',
    'đặt cọooc trước khi vào làm',
    'đ@t c0c trước khi vào làm',
    'datcoc',
    'Nộp phí hồ sơ 300k',
    'nop phi ho so 300k',
    'Ph1 h0 s0 300k',
    'phí  hồ_sơ 300k',
    'Mô hình đa cấp hấp dẫn',
    'da cap',
    'ĐA-CẤP',
    'Việc nhẹ lương cao ngay tại nhà',
    'viec nhe luong cao',
    'vieecnhe luong caoo',
    'việc nhẹ, lương cao',
    'Kiếm tiền online mỗi ngày',
    'Tuyển cộng tác viên MLM',
    'phí đào tạo 2 triệu',
    'phi dao tao 2 trieu',
  ])('bắt "%s" là từ khóa lừa đảo', (text) => {
    expect(inDescription(text)).toContain('scam_keyword');
  });

  it.each(['Chơi cá cược bóng đá', 'ca cuoc bong da', 'Quản lý nhà cái online', 'lô đề mỗi ngày', 'l0 d3'])(
    'bắt "%s" là từ khóa cấm',
    (text) => {
      expect(inDescription(text)).toContain('banned_keyword');
    },
  );

  it('không báo nhầm các cụm từ hợp lệ gần giống', () => {
    expect(inDescription('Nhận lương ngày 5 hằng tháng, được ứng lương khi cần, thu tiền khách hàng và nộp tiền vào ngân hàng.')).toEqual([]);
    expect(inDescription('Nhận đơn hàng từ khách, đóng gói và giao hàng, kinh nghiệm đầu tư chứng khoán.')).toEqual([]);
  });
});

describe('lương bất thường so với cấp bậc', () => {
  it('vượt trần của cấp bậc', () => {
    expect(check({ level: 'intern', salary: { min: 20000000, max: 40000000 } })).toContain('salary_anomaly');
    expect(check({ level: 'junior', salary: { min: 50000000, max: 60000000 } })).toContain('salary_anomaly');
    expect(check({ level: 'senior', salary: { min: 50000000, max: 100000000 } })).not.toContain('salary_anomaly');
  });

  it('khoảng lương quá rộng, lương nhỏ bất thường cho toàn thời gian, đơn vị USD quy đổi', () => {
    expect(check({ salary: { min: 5000000, max: 30000000 } })).toContain('salary_anomaly');
    expect(check({ salary: { min: 15, max: 25 } })).toContain('salary_anomaly');
    expect(check({ salary: { min: 1000, max: 1500, currency: 'USD' } })).not.toContain('salary_anomaly');
    expect(check({ level: 'junior', salary: { min: 3000, max: 4000, currency: 'USD' } })).toContain('salary_anomaly');
  });

  it('lương thỏa thuận hoặc không khai báo thì không bị gắn cờ', () => {
    expect(check({ salary: { min: null, max: null, negotiable: true } })).toEqual([]);
    expect(check({ salary: undefined })).toEqual([]);
    expect(check({ employmentType: 'part-time', salary: { min: 500000, max: 1000000 } })).not.toContain('salary_anomaly');
  });
});

describe('tiêu đề', () => {
  it('toàn chữ hoa hoặc quá ngắn', () => {
    expect(check({ title: 'TUYỂN NHÂN VIÊN GẤP' })).toContain('title_caps');
    expect(check({ title: 'PHP DEVELOPER' })).toContain('title_caps');
    expect(check({ title: 'Dev' })).toContain('title_short');
    expect(check({ title: 'IT' })).toEqual(['title_short']);
    expect(check({ title: 'Kế toán' })).toEqual([]);
    expect(check({ title: 'Nhân viên IT Helpdesk' })).toEqual([]);
  });
});

describe('nội dung gần trùng', () => {
  const pool = [{ title: clean.title, description: clean.description }];

  it('giống hệt, đổi dấu cách / dấu câu / hoa thường vẫn bị bắt', () => {
    expect(check({}, { pool })).toContain('duplicate');
    expect(check({ title: 'BACKEND   DEVELOPER, NODE.JS!!', description: clean.description.toUpperCase() }, { pool })).toContain('duplicate');
    expect(contentFingerprint({ title: 'A b', description: 'c  d' })).toBe(contentFingerprint({ title: 'a, B', description: 'C d.' }));
  });

  it('gần trùng (đổi vài từ) bị bắt, nội dung khác thì không', () => {
    const near = clean.description.replace('nhóm nhỏ', 'nhóm lớn');
    expect(isDuplicate({ title: clean.title, description: near }, pool, 0.6)).toBe(true);
    const other = { title: 'Kế toán tổng hợp', description: 'Lập báo cáo tài chính, theo dõi công nợ, làm việc với cơ quan thuế và kiểm toán độc lập mỗi quý.' };
    expect(check(other, { pool })).not.toContain('duplicate');
  });

  it('ngưỡng cấu hình được', () => {
    const near = { title: clean.title, description: `${clean.description} Thêm một câu mô tả mới hoàn toàn khác biệt về quyền lợi.` };
    expect(isDuplicate(near, pool, 0.5)).toBe(true);
    expect(isDuplicate(near, pool, 1)).toBe(false);
  });
});

describe('chuẩn hóa từ khóa', () => {
  it('bỏ dấu, thay số bằng chữ, gộp chữ lặp và ký tự chen', () => {
    expect(keywordForm('Đ@t  c0cc!!')).toBe('dat coc');
    expect(keywordForm('Ph1-H0_S0')).toBe('phi ho so');
    expect(keywordForm('ĐA CẤP')).toBe('da cap');
  });

  it('bỏ ký tự vô hình và đổi chữ Cyrillic giống Latin', () => {
    expect(keywordForm('d\u200bat c\u200boc')).toBe('dat coc'); // ký tự độ rộng bằng không chen giữa
    expect(keywordForm('d\u0430t c\u043ec')).toBe('dat coc'); // \u0430, \u043e là Cyrillic
  });
});
