import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Descriptions,
  Drawer,
  Input,
  Result,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { AuditLogEntry, UiSimState, UserRole } from '../../types/erp';
import { erpApi } from '../../services/api';
import { StateGuard } from '../../components/StateGuard';
import { LtrValue } from '../../components/LtrValue';
import { renderArabicWithLtrIds } from '../../utils/arabicText';

const { Text, Title } = Typography;

interface AuditLogPageProps {
  role: UserRole;
  simState: UiSimState;
  onRetry: () => void;
}

export const AuditLogPage: React.FC<AuditLogPageProps> = ({ role, simState, onRetry }) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [activeLog, setActiveLog] = useState<AuditLogEntry | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await erpApi.listAudit({ q: search, status: statusFilter });
      setLogs(res.logs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تحميل سجل العمليات');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const columns: ColumnsType<AuditLogEntry> = [
    {
      title: 'التوقيت',
      dataIndex: 'timestamp',
      key: 'timestamp',
      width: 145,
      render: (v: string) => <LtrValue value={v} />,
    },
    {
      title: 'المنفّذ',
      key: 'actor',
      width: 210,
      render: (_, rec) => (
        <div>
          <Text strong style={{ display: 'block' }}>
            {rec.actorName}
          </Text>
          <LtrValue value={rec.actorEmail} mono style={{ fontSize: 11.5 }} />
        </div>
      ),
    },
    {
      title: 'العملية',
      dataIndex: 'summary',
      key: 'summary',
      render: (s: string) => <span>{renderArabicWithLtrIds(s)}</span>,
    },
    {
      title: 'النتيجة',
      dataIndex: 'status',
      key: 'status',
      width: 96,
      render: (s: string) => (
        <Tag color={s === 'نجاح' ? 'green' : 'red'} style={{ margin: 0 }}>
          {s}
        </Tag>
      ),
    },
  ];

  const effectiveSim: UiSimState =
    simState !== 'ready' ? simState : loading ? 'loading' : 'ready';

  return (
    <StateGuard simState={effectiveSim} onRetry={() => { onRetry(); loadData(); }}>
      {errorMsg ? (
        <Card>
          <Result
            status="403"
            title="الوصول مرفوض من الخادم"
            subTitle={errorMsg}
            extra={
              <Button icon={<ReloadOutlined />} onClick={loadData}>
                إعادة المحاولة
              </Button>
            }
          />
        </Card>
      ) : (
        <Space direction="vertical" size={14} style={{ width: '100%' }} className="erp-panel-enter">
          <Card styles={{ body: { padding: '14px 18px' } }}>
            <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
              <div>
                <Title level={4} style={{ margin: 0 }}>
                  سجل العمليات والتدقيق
                </Title>
                <Text type="secondary" style={{ fontSize: 12.5 }}>
                  سجل دائم غير قابل للحذف أو التعديل لجميع العمليات ومحاولات الوصول المرفوضة
                </Text>
              </div>
              <Space wrap>
                <Input
                  allowClear
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث في السجل أو المنفّذ..."
                  prefix={<SearchOutlined />}
                  style={{ width: 240 }}
                />
                <Select
                  value={statusFilter}
                  onChange={setStatusFilter}
                  style={{ width: 120 }}
                  options={[
                    { label: 'كل النتائج', value: 'ALL' },
                    { label: 'نجاح', value: 'نجاح' },
                    { label: 'مرفوض', value: 'مرفوض' },
                  ]}
                />
                <Button icon={<ReloadOutlined />} onClick={loadData}>
                  تحديث
                </Button>
              </Space>
            </Space>
          </Card>

          <Card styles={{ body: { padding: 0 } }}>
            <Table<AuditLogEntry>
              rowKey="id"
              columns={columns}
              dataSource={logs}
              size="middle"
              pagination={{ pageSize: 12 }}
              onRow={(rec) => ({
                onClick: () => setActiveLog(rec),
                style: { cursor: 'pointer' },
              })}
            />
          </Card>
        </Space>
      )}

      <Drawer
        placement="left"
        width={430}
        open={activeLog !== null}
        onClose={() => setActiveLog(null)}
        title="تفاصيل حدث التدقيق"
      >
        {activeLog && (
          <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="رقم الحدث">
                <LtrValue value={activeLog.id} mono copyable />
              </Descriptions.Item>
              <Descriptions.Item label="التوقيت">
                <LtrValue value={activeLog.timestamp} />
              </Descriptions.Item>
              <Descriptions.Item label="المنفّذ">{activeLog.actorName}</Descriptions.Item>
              <Descriptions.Item label="البريد">
                <LtrValue value={activeLog.actorEmail} mono />
              </Descriptions.Item>
              <Descriptions.Item label="الدور">{activeLog.actorRole}</Descriptions.Item>
              <Descriptions.Item label="النتيجة">
                <Tag color={activeLog.status === 'نجاح' ? 'green' : 'red'}>
                  {activeLog.status}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="الهدف">
                <LtrValue value={activeLog.targetId || '—'} mono />
              </Descriptions.Item>
              <Descriptions.Item label="الملخص">
                {renderArabicWithLtrIds(activeLog.summary)}
              </Descriptions.Item>
            </Descriptions>

            {activeLog.changes && (
              <Card size="small" title="تفاصيل التغيير (قبل / بعد)">
                <pre
                  dir="ltr"
                  style={{
                    margin: 0,
                    fontSize: 12,
                    overflowX: 'auto',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {JSON.stringify(activeLog.changes, null, 2)}
                </pre>
              </Card>
            )}
          </Space>
        )}
      </Drawer>
    </StateGuard>
  );
};
