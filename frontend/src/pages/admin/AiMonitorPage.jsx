import { Alert, App, Card, Switch, Table } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAiStats, updateAiSettings } from '../../api/admin';
import { getErrorMessage } from '../../api/axios';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import MiniBarChart from '../../components/MiniBarChart';
import PageHeader from '../../components/PageHeader';
import StatTile, { StatGrid } from '../../components/StatTile';
import { AI_FAILURE_GROUP_LABEL, AI_TOOL_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';
import { formatDateTimeShort } from '../../components/jobFormat';

const DAYS = 14;
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

// Cầu dao ngân sách hôm nay: thanh phần trăm, đổi sắc khi gần hết
function BudgetMeter({ today }) {
  const tone = today.exhausted ? 'danger' : today.percent >= today.warnPercent ? 'warn' : 'ok';
  const reset = formatDateTimeShort(today.resetAt);
  return (
    <Card title="Cầu dao ngân sách hôm nay" className="ai-meter">
      <div className="ai-meter__head">
        <strong className="num ai-meter__value">
          {today.calls} / {today.limit}
        </strong>
        <span className="muted">lượt gọi LLM thật ({today.percent}%)</span>
      </div>
      <div
        className={`ai-meter__track ai-meter__track--${tone}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={today.percent}
        aria-label={`Đã dùng ${today.percent}% ngân sách AI hôm nay`}
      >
        <i style={{ width: `${today.percent}%` }} />
        <span className="ai-meter__mark" style={{ left: `${today.warnPercent}%` }} title={`Cảnh báo từ ${today.warnPercent}%`} />
      </div>
      {today.exhausted ? (
        <Alert
          type="error"
          showIcon
          message="Ngân sách AI hôm nay đã hết"
          description={`Mọi công cụ AI đang trả bản mẫu (lý do "budget"). Hệ thống tự mở lại lúc ${reset} (00:00 giờ Việt Nam).`}
        />
      ) : today.percent >= today.warnPercent ? (
        <Alert type="warning" showIcon message={`Đã dùng từ ${today.warnPercent}% ngân sách hôm nay`} description={`Khi hết, các công cụ AI chuyển sang bản mẫu cho tới ${reset}.`} />
      ) : (
        <p className="muted ai-meter__note">Tự đặt lại lúc {reset} (00:00 giờ Việt Nam). Cảnh báo admin khi đạt {today.warnPercent}%.</p>
      )}
    </Card>
  );
}

function SwitchCard({ enabled }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: updateAiSettings,
    onSuccess: ({ enabled: next }) => {
      queryClient.invalidateQueries({ queryKey: ['admin-ai'] });
      message.success(next ? 'Đã bật lại các công cụ AI' : 'Đã tạm tắt các công cụ AI');
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không đổi được công tắc, vui lòng thử lại')),
  });

  return (
    <Card title="Công tắc AI toàn hệ thống">
      <div className="ai-switch">
        <div>
          <strong id="ai-switch-label">{enabled ? 'Các công cụ AI đang bật' : 'Các công cụ AI đang tạm tắt'}</strong>
          <p className="muted ai-switch__hint">
            Khi tắt, mọi công cụ AI trả bản mẫu (lý do "disabled") và không gọi nhà cung cấp, hệ thống vẫn chạy bình thường. Dùng khi nghi ngờ lạm dụng hoặc cần
            dừng chi phí ngay.
          </p>
        </div>
        <Switch
          aria-labelledby="ai-switch-label"
          checked={enabled}
          loading={mutation.isPending}
          checkedChildren="Bật"
          unCheckedChildren="Tắt"
          onChange={(v) => mutation.mutate(v)}
        />
      </div>
    </Card>
  );
}

export default function AiMonitorPage() {
  usePageMeta('Theo dõi AI');
  const { data: s, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-ai', DAYS],
    queryFn: () => getAiStats(DAYS),
    refetchInterval: 60_000,
  });

  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const { totals, today } = s;
  const failureTotal = Object.values(totals.failures).reduce((a, b) => a + b, 0);
  const blockedTotal = totals.blocked.budget + totals.blocked.disabled;
  const toolRows = Object.entries(totals.byTool)
    .map(([tool, v]) => ({ key: tool, tool, ...v, rate: v.results ? v.templates / v.results : null }))
    .sort((a, b) => b.calls - a.calls);
  const maxFailure = Math.max(1, ...Object.values(totals.failures));
  const rateTone = totals.templateRate >= 0.3 ? 'warn' : undefined;

  return (
    <div>
      <PageHeader title="Theo dõi AI" subtitle={`Lượt gọi LLM, bản mẫu và lỗi trong ${DAYS} ngày gần nhất (giờ Việt Nam)`} />

      <div className="grid-2">
        <BudgetMeter today={today} />
        <SwitchCard enabled={s.enabled} />
      </div>

      <div className="gap-top">
        <StatGrid min={170}>
          <StatTile label="Lượt gọi hôm nay" value={today.calls} tone={today.exhausted ? 'warn' : undefined} />
          <StatTile label={`Lượt gọi ${DAYS} ngày`} value={totals.calls} />
          <StatTile label="Tỉ lệ dùng bản mẫu" value={`${Math.round(totals.templateRate * 100)}%`} tone={rateTone} hint={`${totals.templates}/${totals.results} kết quả`} />
          <StatTile label="Lượt lỗi" value={failureTotal} tone={failureTotal ? 'warn' : undefined} />
          <StatTile label="Bị chặn trước khi gọi" value={blockedTotal} hint={`ngân sách ${totals.blocked.budget} · tắt AI ${totals.blocked.disabled}`} />
        </StatGrid>
      </div>

      <Card title={`Lượt gọi LLM theo ngày (${DAYS} ngày)`} className="gap-top">
        <MiniBarChart data={s.days.map((d) => ({ date: d.day, count: d.calls }))} unit="lượt" />
      </Card>

      <div className="grid-2 gap-top">
        <Card title="Theo công cụ" className="panel--flush-card">
          {toolRows.length ? (
            <Table
              size="small"
              pagination={false}
              rowKey="key"
              dataSource={toolRows}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'Công cụ', dataIndex: 'tool', render: (t) => AI_TOOL_LABEL[t] || t },
                { title: 'Lượt gọi', dataIndex: 'calls', align: 'right', render: (n) => <span className="num">{n}</span> },
                { title: 'Kết quả', dataIndex: 'results', align: 'right', render: (n) => <span className="num">{n}</span> },
                {
                  title: 'Bản mẫu',
                  dataIndex: 'rate',
                  align: 'right',
                  render: (r, row) => (r == null ? <span className="muted">—</span> : <span className="num">{Math.round(r * 100)}% ({row.templates})</span>),
                },
              ]}
            />
          ) : (
            <EmptyState description="Chưa có lượt gọi AI nào." />
          )}
        </Card>

        <Card title="Lỗi theo nhóm">
          {failureTotal === 0 ? (
            <EmptyState description="Không có lượt lỗi nào." />
          ) : (
            Object.entries(AI_FAILURE_GROUP_LABEL).map(([group, label]) => (
              <div key={group} className="rank-row">
                <div className="rank-row__head">
                  <span>{label}</span>
                  <strong className="num">{totals.failures[group] || 0}</strong>
                </div>
                <span className="bar" role="img" aria-label={`${label}: ${totals.failures[group] || 0} lượt`}>
                  <i style={{ width: `${percent(totals.failures[group] || 0, maxFailure)}%` }} />
                </span>
              </div>
            ))
          )}
          <p className="muted ai-note">
            Hết hạn mức nhà cung cấp và quá tải thường tự hết; lỗi cấu hình (khóa API, tên model) cần sửa ở máy chủ.
          </p>
        </Card>
      </div>

      <Card title="Người dùng dùng nhiều nhất hôm nay" className="gap-top panel--flush-card">
        {s.topUsers.length ? (
          <Table
            size="small"
            pagination={false}
            rowKey="userId"
            dataSource={s.topUsers}
            scroll={{ x: 'max-content' }}
            columns={[
              { title: '#', width: 48, render: (_, __, i) => i + 1 },
              { title: 'Họ tên', dataIndex: 'fullName', render: (v) => v || <span className="muted">(đã xóa)</span> },
              { title: 'Email', dataIndex: 'email', render: (v) => v || <span className="muted">—</span> },
              { title: 'Lượt gọi LLM', dataIndex: 'calls', align: 'right', render: (n) => <strong className="num">{n}</strong> },
            ]}
          />
        ) : (
          <EmptyState description="Hôm nay chưa có ai dùng AI." />
        )}
      </Card>
    </div>
  );
}
