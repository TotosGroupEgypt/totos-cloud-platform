import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Grid,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Select,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CheckCircleOutlined,
  DollarOutlined,
  EyeOutlined,
  PlusCircleOutlined,
  ReloadOutlined,
  ShoppingCartOutlined,
  UploadOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import {
  ActiveRoute,
  CustodyOverview,
  CustodyRecord,
  CustodyTopUpRecord,
  PaymentMethod,
  PurchaseArchiveEntry,
  UiSimState,
  UserRole,
} from '../types/erp';
import { erpApi } from '../services/api';
import { LtrValue } from '../components/LtrValue';
import { PrivateFilePreviewModal } from '../components/PrivateFilePreviewModal';

const { Text, Title } = Typography;
const { useBreakpoint } = Grid;

const PAYMENT_METHODS: PaymentMethod[] = ['تحويل بنكي', 'انستا باي', 'فودافون كاش', 'نقدي'];

interface CustodyPageProps {
  role: UserRole;
  simState: UiSimState;
  onRetry: () => void;
  onNavigate: (route: ActiveRoute) => void;
}

function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string; fileName: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        base64: String(reader.result || ''),
        mimeType: file.type || 'image/jpeg',
        fileName: file.name,
      });
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الصورة'));
    reader.readAsDataURL(file);
  });
}

export const CustodyPage: React.FC<CustodyPageProps> = ({
  role,
  simState,
  onRetry,
  onNavigate,
}) => {
  const screens = useBreakpoint();
  const isMobile = screens.md === false;
  const isAdmin = role === 'ADMIN';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<CustodyOverview | null>(null);
  const [tab, setTab] = useState<'ledger' | 'topups' | 'expenses'>('ledger');

  // Top-up modal (Admin only)
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState<number | null>(null);
  const [topupMethod, setTopupMethod] = useState<PaymentMethod>('انستا باي');
  const [topupRunner, setTopupRunner] = useState('كريم حسن (مسئول المشتريات)');
  const [topupNotes, setTopupNotes] = useState('');
  const [topupProof, setTopupProof] = useState<{ base64: string; mimeType: string; fileName: string } | null>(
    null
  );
  const [submittingTopup, setSubmittingTopup] = useState(false);

  // Extra expense modal
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expenseAmount, setExpenseAmount] = useState<number | null>(null);
  const [expenseReason, setExpenseReason] = useState('');
  const [expenseReceipt, setExpenseReceipt] = useState<{
    base64: string;
    mimeType: string;
    fileName: string;
  } | null>(null);
  const [submittingExpense, setSubmittingExpense] = useState(false);

  // Private file preview
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState('معاينة مستند خاص');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await erpApi.getCustodyOverview();
      setOverview(data);
      if (data.activeCustody?.runnerName) {
        setTopupRunner(data.activeCustody.runnerName);
      }
    } catch (err: any) {
      setError(err?.message || 'تعذّر تحميل بيانات العهدة');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleTopUp = async () => {
    if (!topupAmount || topupAmount <= 0) {
      message.warning('أدخل مبلغ شحن صحيحاً أكبر من صفر');
      return;
    }
    setSubmittingTopup(true);
    try {
      const res = await erpApi.topUpCustody({
        amount: topupAmount,
        method: topupMethod,
        runnerName: topupRunner,
        notes: topupNotes,
        proofBase64: topupProof?.base64,
        proofMimeType: topupProof?.mimeType,
        proofFileName: topupProof?.fileName,
        opId: `topup-${Date.now()}`,
      });
      message.success(
        `تم فتح العهدة الجديدة ${res.custody.id} بإجمالي ${res.custody.cashReceived.toFixed(2)} ج.م`
      );
      setTopupOpen(false);
      setTopupAmount(null);
      setTopupNotes('');
      setTopupProof(null);
      await loadData();
    } catch (err: any) {
      message.error(err?.message || 'تعذّر شحن العهدة');
    } finally {
      setSubmittingTopup(false);
    }
  };

  const handleExtraExpense = async () => {
    if (!expenseAmount || expenseAmount <= 0) {
      message.warning('أدخل قيمة المصروف');
      return;
    }
    if (expenseReason.trim().length < 2) {
      message.warning('اكتب سبب المصروف الإضافي');
      return;
    }
    setSubmittingExpense(true);
    try {
      await erpApi.addCustodyExtraExpense({
        amount: expenseAmount,
        reason: expenseReason,
        receiptBase64: expenseReceipt?.base64,
        receiptMimeType: expenseReceipt?.mimeType,
        receiptFileName: expenseReceipt?.fileName,
        opId: `exp-${Date.now()}`,
      });
      message.success('تم تسجيل المصروف الإضافي وخصمه من العهدة المفتوحة');
      setExpenseOpen(false);
      setExpenseAmount(null);
      setExpenseReason('');
      setExpenseReceipt(null);
      await loadData();
    } catch (err: any) {
      message.error(err?.message || 'تعذّر تسجيل المصروف');
    } finally {
      setSubmittingExpense(false);
    }
  };

  const handleSettle = async () => {
    try {
      const res = await erpApi.settleCustody({
        notes: 'تسوية يدوية من الإدارة',
        opId: `settle-${Date.now()}`,
      });
      message.success(`تمت تسوية وإغلاق العهدة ${res.custody.id}`);
      await loadData();
    } catch (err: any) {
      message.error(err?.message || 'تعذّر تسوية العهدة');
    }
  };

  const ledgerColumns: ColumnsType<CustodyRecord> = [
    {
      title: 'كود العهدة',
      dataIndex: 'id',
      width: 150,
      render: (v: string) => <LtrValue value={v} copyable style={{ fontWeight: 700 }} />,
    },
    {
      title: 'التاريخ',
      dataIndex: 'date',
      width: 110,
      render: (v: string) => <LtrValue value={v} />,
    },
    {
      title: 'مسئول المشتريات',
      dataIndex: 'runnerName',
    },
    {
      title: 'المبلغ المستلم',
      dataIndex: 'cashReceived',
      align: 'center',
      render: (v: number, r) => (
        <Space direction="vertical" size={0} align="center">
          <Text strong>
            <LtrValue value={`${Number(v).toFixed(2)} ج.م`} />
          </Text>
          {r.carriedOverBalance !== 0 && (
            <Text type="secondary" style={{ fontSize: 11 }}>
              مرحّل {r.carriedOverBalance.toFixed(2)} + شحن {r.addedAmount.toFixed(2)}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: 'مشتريات (فيزا)',
      dataIndex: 'totalPurchases',
      align: 'center',
      render: (v: number) => <LtrValue value={`${Number(v).toFixed(2)} ج.م`} />,
    },
    {
      title: 'مصروفات إضافية',
      dataIndex: 'extraExpenses',
      align: 'center',
      render: (v: number) => <LtrValue value={`${Number(v).toFixed(2)} ج.م`} />,
    },
    {
      title: 'الرصيد المتبقي',
      dataIndex: 'remainingBalance',
      align: 'center',
      render: (v: number) => (
        <Text strong style={{ color: v < 0 ? '#dc2626' : '#16a34a' }}>
          <LtrValue value={`${Number(v).toFixed(2)} ج.م`} />
        </Text>
      ),
    },
    {
      title: 'الحالة',
      dataIndex: 'status',
      width: 130,
      render: (s: CustodyRecord['status']) =>
        s === 'مفتوحة / جارية' ? <Tag color="green">{s}</Tag> : <Tag color="default">{s}</Tag>,
    },
  ];

  const topupColumns: ColumnsType<CustodyTopUpRecord> = [
    {
      title: 'التاريخ',
      dataIndex: 'transferDate',
      width: 140,
      render: (v: string) => <LtrValue value={v} style={{ fontSize: 12 }} />,
    },
    {
      title: 'كود العهدة',
      dataIndex: 'custodyId',
      render: (v: string) => <LtrValue value={v} copyable />,
    },
    {
      title: 'مبلغ الشحن',
      dataIndex: 'amount',
      render: (v: number) => (
        <Text strong style={{ color: '#16a34a' }}>
          <LtrValue value={`+${Number(v).toFixed(2)} ج.م`} />
        </Text>
      ),
    },
    {
      title: 'المرحّل السابق',
      dataIndex: 'carriedOverBalance',
      render: (v: number) => <LtrValue value={`${Number(v).toFixed(2)} ج.م`} />,
    },
    {
      title: 'طريقة الدفع',
      dataIndex: 'method',
      render: (m: PaymentMethod) => <Tag color="blue">{m}</Tag>,
    },
    {
      title: 'بواسطة',
      dataIndex: 'addedByName',
    },
    {
      title: 'إثبات التحويل',
      key: 'proof',
      width: 120,
      render: (_, r) =>
        r.proofFileId ? (
          <Button
            size="small"
            icon={<EyeOutlined />}
            onClick={() => {
              setPreviewTitle(`إثبات تحويل العهدة ${r.custodyId}`);
              setPreviewFileId(r.proofFileId);
            }}
          >
            عرض
          </Button>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
  ];

  const financialEntries: PurchaseArchiveEntry[] = (overview?.purchasesArchive || []).filter(
    (e) => e.type === 'VISA-RECEIPT' || e.type === 'EXTRA_EXPENSE'
  );

  const expenseColumns: ColumnsType<PurchaseArchiveEntry> = [
    {
      title: 'الوقت',
      dataIndex: 'timestamp',
      width: 140,
      render: (v: string) => <LtrValue value={v} style={{ fontSize: 12 }} />,
    },
    {
      title: 'العهدة',
      dataIndex: 'custodyId',
      width: 140,
      render: (v: string) => <LtrValue value={v} />,
    },
    {
      title: 'النوع',
      dataIndex: 'type',
      width: 130,
      render: (t: PurchaseArchiveEntry['type']) =>
        t === 'VISA-RECEIPT' ? <Tag color="purple">ريسيت فيزا</Tag> : <Tag color="volcano">مصروف إضافي</Tag>,
    },
    {
      title: 'البيان',
      dataIndex: 'productName',
    },
    {
      title: 'القيمة',
      dataIndex: 'costEgp',
      render: (v: number) => (
        <Text strong style={{ color: '#c2410c' }}>
          <LtrValue value={`-${Number(v).toFixed(2)} ج.م`} />
        </Text>
      ),
    },
    {
      title: 'الإيصال',
      key: 'file',
      width: 110,
      render: (_, r) =>
        r.receiptFileId ? (
          <Button
            size="small"
            icon={<EyeOutlined />}
            onClick={() => {
              setPreviewTitle(r.productName);
              setPreviewFileId(r.receiptFileId);
            }}
          >
            عرض
          </Button>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
  ];

  if (simState === 'loading' || loading) {
    return (
      <Card>
        <Skeleton active paragraph={{ rows: 6 }} />
      </Card>
    );
  }

  if (simState === 'error' || error) {
    return (
      <Alert
        type="error"
        showIcon
        message="تعذّر تحميل بيانات العهدة"
        description={error || 'حدث خطأ أثناء الاتصال بالخادم'}
        action={
          <Button size="small" onClick={() => { onRetry(); loadData(); }}>
            إعادة المحاولة
          </Button>
        }
      />
    );
  }

  const active = overview?.activeCustody || null;
  const rolloverPreview = (active ? active.remainingBalance : 0) + (Number(topupAmount) || 0);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      {/* Header */}
      <Row gutter={[12, 12]} align="middle">
        <Col xs={24} lg={13}>
          <Space direction="vertical" size={2}>
            <Title level={4} style={{ margin: 0 }}>
              العهدة النقدية — فريق المشتريات
            </Title>
            <Text type="secondary">
              المصروف الفعلي يُحسب حصرياً من ريسيتات الفيزا + المصروفات الإضافية. وعند شحن عهدة جديدة تُغلق العهدة المفتوحة ويُرحّل صافي رصيدها تلقائياً.
            </Text>
          </Space>
        </Col>
        <Col xs={24} lg={11} style={{ textAlign: isMobile ? 'right' : 'left' }}>
          <Space wrap>
            <Button icon={<ReloadOutlined />} onClick={loadData}>
              تحديث
            </Button>
            <Button icon={<ShoppingCartOutlined />} onClick={() => onNavigate('amazon-purchasing')}>
              قائمة المشتريات
            </Button>
            {active && (
              <Button icon={<DollarOutlined />} onClick={() => setExpenseOpen(true)}>
                مصروف إضافي
              </Button>
            )}
            {isAdmin && (
              <>
                <Button type="primary" icon={<PlusCircleOutlined />} onClick={() => setTopupOpen(true)}>
                  شحن عهدة جديدة
                </Button>
                {active && (
                  <Popconfirm
                    title="تسوية وإغلاق العهدة المفتوحة؟"
                    description="سيتم إغلاق العهدة الحالية كـ «تمت التسوية» دون فتح عهدة جديدة."
                    okText="نعم، تسوية"
                    cancelText="إلغاء"
                    onConfirm={handleSettle}
                  >
                    <Button danger icon={<CheckCircleOutlined />}>
                      تسوية العهدة
                    </Button>
                  </Popconfirm>
                )}
              </>
            )}
          </Space>
        </Col>
      </Row>

      {/* Active Custody Summary */}
      {active ? (
        <Card
          size="small"
          style={{ borderInlineStart: '4px solid #f97316' }}
          title={
            <Space wrap>
              <WalletOutlined style={{ color: '#f97316' }} />
              <span>العهدة المفتوحة الحالية:</span>
              <LtrValue value={active.id} copyable style={{ fontWeight: 700 }} />
              <Tag color="green">{active.status}</Tag>
              <Text type="secondary">مسئول المشتريات: {active.runnerName}</Text>
            </Space>
          }
        >
          <Row gutter={[12, 12]}>
            <Col xs={12} md={6}>
              <Statistic title="إجمالي المستلم" value={active.cashReceived} precision={2} suffix="ج.م" />
            </Col>
            <Col xs={12} md={6}>
              <Statistic
                title="مشتريات (ريسيتات الفيزا)"
                value={active.totalPurchases}
                precision={2}
                suffix="ج.م"
                valueStyle={{ color: '#7c3aed' }}
              />
            </Col>
            <Col xs={12} md={6}>
              <Statistic
                title="مصروفات إضافية"
                value={active.extraExpenses}
                precision={2}
                suffix="ج.م"
                valueStyle={{ color: '#ea580c' }}
              />
            </Col>
            <Col xs={12} md={6}>
              <Statistic
                title="الرصيد المتبقي"
                value={active.remainingBalance}
                precision={2}
                suffix="ج.م"
                valueStyle={{
                  color: active.remainingBalance < 500 ? '#dc2626' : '#16a34a',
                  fontWeight: 700,
                }}
              />
            </Col>
          </Row>
        </Card>
      ) : (
        <Card>
          <Empty description="لا توجد عهدة مفتوحة حالياً — يمكن للإدارة فتح وشحن عهدة جديدة." />
        </Card>
      )}

      {/* Tabs */}
      <Card size="small">
        <Segmented
          block={isMobile}
          value={tab}
          onChange={(v) => setTab(v as 'ledger' | 'topups' | 'expenses')}
          options={[
            { label: `دفتر العهد (${overview?.ledger.length || 0})`, value: 'ledger' },
            { label: `سجل الشحن (${overview?.topups.length || 0})`, value: 'topups' },
            { label: `الريسيتات والمصروفات (${financialEntries.length})`, value: 'expenses' },
          ]}
        />
      </Card>

      {tab === 'ledger' && (
        <Card bodyStyle={{ padding: 0 }}>
          <Table
            rowKey="id"
            columns={ledgerColumns}
            dataSource={overview?.ledger || []}
            pagination={{ pageSize: 15 }}
            scroll={{ x: 820 }}
          />
        </Card>
      )}

      {tab === 'topups' && (
        <Card bodyStyle={{ padding: 0 }}>
          <Table
            rowKey="id"
            columns={topupColumns}
            dataSource={overview?.topups || []}
            pagination={{ pageSize: 15 }}
            scroll={{ x: 760 }}
            locale={{ emptyText: 'لا توجد عمليات شحن عهدة مسجلة بعد' }}
          />
        </Card>
      )}

      {tab === 'expenses' && (
        <Card bodyStyle={{ padding: 0 }}>
          <Table
            rowKey="id"
            columns={expenseColumns}
            dataSource={financialEntries}
            pagination={{ pageSize: 15 }}
            scroll={{ x: 720 }}
            locale={{ emptyText: 'لا توجد ريسيتات أو مصروفات إضافية مسجلة بعد' }}
          />
        </Card>
      )}

      {/* Admin Top-Up Rollover Modal */}
      <Modal
        open={topupOpen}
        onCancel={() => setTopupOpen(false)}
        title="شحن عهدة جديدة (ترحيل تلقائي للرصيد السابق)"
        okText="تأكيد الشحن والترحيل"
        cancelText="إلغاء"
        confirmLoading={submittingTopup}
        onOk={handleTopUp}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            message={
              active ? (
                <span>
                  سيتم إغلاق العهدة <strong>{active.id}</strong> وترحيل صافي رصيدها ({active.remainingBalance.toFixed(2)} ج.م) تلقائياً. الإجمالي الجديد:{' '}
                  <strong>{rolloverPreview.toFixed(2)} ج.م</strong>
                </span>
              ) : (
                'سيتم فتح عهدة جديدة مفتوحة / جارية.'
              )
            }
          />
          <div>
            <Text strong>مبلغ الشحن المضاف (ج.م) *</Text>
            <InputNumber
              min={1}
              step={100}
              precision={2}
              value={topupAmount}
              onChange={(v) => setTopupAmount(v)}
              placeholder="مثال: 5000"
              style={{ width: '100%', marginTop: 4 }}
            />
          </div>
          <div>
            <Text strong>طريقة الدفع المعتمدة *</Text>
            <Select
              value={topupMethod}
              onChange={(v) => setTopupMethod(v)}
              style={{ width: '100%', marginTop: 4 }}
              options={PAYMENT_METHODS.map((m) => ({ label: m, value: m }))}
            />
          </div>
          <div>
            <Text strong>مسئول المشتريات</Text>
            <Input
              value={topupRunner}
              onChange={(e) => setTopupRunner(e.target.value)}
              style={{ marginTop: 4 }}
            />
          </div>
          <div>
            <Text strong>ملاحظات</Text>
            <Input.TextArea
              rows={2}
              value={topupNotes}
              onChange={(e) => setTopupNotes(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'inline-block', width: '100%' }}>
              <input
                type="file"
                accept="image/*,application/pdf"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const enc = await readFileAsBase64(f);
                    setTopupProof(enc);
                    message.success(`تم إرفاق إثبات التحويل الخاص: ${f.name}`);
                  } catch (err: any) {
                    message.error(err?.message || 'فشل قراءة الملف');
                  }
                }}
              />
              <Button block icon={<UploadOutlined />} type={topupProof ? 'dashed' : 'default'}>
                {topupProof ? `إثبات مرفق: ${topupProof.fileName}` : 'إرفاق إثبات التحويل (مستند خاص - اختياري)'}
              </Button>
            </label>
          </div>
        </Space>
      </Modal>

      {/* Extra Expense Modal */}
      <Modal
        open={expenseOpen}
        onCancel={() => setExpenseOpen(false)}
        title="تسجيل مصروف إضافي على العهدة المفتوحة"
        okText="تسجيل المصروف"
        cancelText="إلغاء"
        confirmLoading={submittingExpense}
        onOk={handleExtraExpense}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <div>
            <Text strong>القيمة (ج.م) *</Text>
            <InputNumber
              min={1}
              step={10}
              precision={2}
              value={expenseAmount}
              onChange={(v) => setExpenseAmount(v)}
              style={{ width: '100%', marginTop: 4 }}
            />
          </div>
          <div>
            <Text strong>السبب / البيان *</Text>
            <Input
              value={expenseReason}
              onChange={(e) => setExpenseReason(e.target.value)}
              placeholder="مثال: مواصلات جولة فتح الله / أكياس تغليف"
              style={{ marginTop: 4 }}
            />
          </div>
          <div>
            <label style={{ display: 'inline-block', width: '100%' }}>
              <input
                type="file"
                accept="image/*,application/pdf"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const enc = await readFileAsBase64(f);
                    setExpenseReceipt(enc);
                    message.success(`تم إرفاق الإيصال الخاص: ${f.name}`);
                  } catch (err: any) {
                    message.error(err?.message || 'فشل قراءة الملف');
                  }
                }}
              />
              <Button block icon={<UploadOutlined />} type={expenseReceipt ? 'dashed' : 'default'}>
                {expenseReceipt ? `مرفق: ${expenseReceipt.fileName}` : 'إرفاق صورة الإيصال (خاص - اختياري)'}
              </Button>
            </label>
          </div>
        </Space>
      </Modal>

      <PrivateFilePreviewModal
        fileId={previewFileId}
        title={previewTitle}
        onClose={() => setPreviewFileId(null)}
      />
    </Space>
  );
};
