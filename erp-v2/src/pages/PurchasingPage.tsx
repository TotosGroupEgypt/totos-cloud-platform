import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Grid,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CheckCircleOutlined,
  CreditCardOutlined,
  DeleteOutlined,
  EyeOutlined,
  LinkOutlined,
  PlusOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SearchOutlined,
  ShopOutlined,
  ShoppingCartOutlined,
  UploadOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import {
  ActiveRoute,
  CustodyRecord,
  PurchaseArchiveEntry,
  ShoppingListItem,
  UiSimState,
  UserRole,
} from '../types/erp';
import { erpApi } from '../services/api';
import { LtrValue } from '../components/LtrValue';
import { PrivateFilePreviewModal } from '../components/PrivateFilePreviewModal';

const { Text, Title } = Typography;
const { useBreakpoint } = Grid;

interface PurchasingPageProps {
  role: UserRole;
  simState: UiSimState;
  onRetry: () => void;
  onOrdersMutated: () => Promise<void>;
  onNavigate: (route: ActiveRoute) => void;
}

interface DraftReceipt {
  key: string;
  amount: number | null;
  storeName: string;
  branch: string;
  notes: string;
  imageBase64?: string;
  mimeType?: string;
  fileName?: string;
}

function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string; fileName: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        base64: String(reader.result || ''),
        mimeType: file.type || 'image/jpeg',
        fileName: file.name,
      });
    };
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الصورة'));
    reader.readAsDataURL(file);
  });
}

export const PurchasingPage: React.FC<PurchasingPageProps> = ({
  simState,
  onRetry,
  onOrdersMutated,
  onNavigate,
}) => {
  const screens = useBreakpoint();
  const isMobile = screens.md === false;

  const [tab, setTab] = useState<'list' | 'archive'>('list');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ShoppingListItem[]>([]);
  const [totalActiveOrders, setTotalActiveOrders] = useState(0);
  const [totalRemainingQty, setTotalRemainingQty] = useState(0);
  const [archive, setArchive] = useState<PurchaseArchiveEntry[]>([]);
  const [activeCustody, setActiveCustody] = useState<CustodyRecord | null>(null);

  const [searchText, setSearchText] = useState('');
  const [storeFilter, setStoreFilter] = useState<string>('ALL');
  const [selectedItem, setSelectedItem] = useState<ShoppingListItem | null>(null);

  // Partial/Full purchase modal
  const [buyItem, setBuyItem] = useState<ShoppingListItem | null>(null);
  const [buyQty, setBuyQty] = useState<number>(1);
  const [buyStore, setBuyStore] = useState<string>('');
  const [buyBranch, setBuyBranch] = useState<string>('');
  const [buyNotes, setBuyNotes] = useState<string>('');
  const [submittingBuy, setSubmittingBuy] = useState(false);

  // Visa round modal
  const [visaOpen, setVisaOpen] = useState(false);
  const [draftReceipts, setDraftReceipts] = useState<DraftReceipt[]>([
    { key: 'r1', amount: null, storeName: 'فتح الله', branch: 'سموحة', notes: '' },
  ]);
  const [submittingVisa, setSubmittingVisa] = useState(false);

  // Private receipt preview
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, archRes, custRes] = await Promise.all([
        erpApi.getShoppingList(),
        erpApi.listPurchasesArchive({ type: 'ALL' }),
        erpApi.getCustodyOverview().catch(() => null),
      ]);
      setItems(listRes.items);
      setTotalActiveOrders(listRes.totalActiveOrders);
      setTotalRemainingQty(listRes.totalRemainingQty);
      setArchive(archRes.items);
      setActiveCustody(custRes?.activeCustody || null);
    } catch (err: any) {
      setError(err?.message || 'تعذّر تحميل قائمة المشتريات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const stores = useMemo(() => {
    const s = new Set<string>();
    items.forEach((it) => {
      if (it.suggestedStore) s.add(it.suggestedStore);
    });
    return [...s];
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return items.filter((it) => {
      if (storeFilter !== 'ALL' && it.suggestedStore !== storeFilter) return false;
      if (!q) return true;
      return (
        it.asin.toLowerCase().includes(q) ||
        it.nameAr.toLowerCase().includes(q) ||
        it.nameEn.toLowerCase().includes(q) ||
        it.linkedOrderIds.some((o) => o.toLowerCase().includes(q))
      );
    });
  }, [items, searchText, storeFilter]);

  const openBuyModal = (item: ShoppingListItem) => {
    setBuyItem(item);
    setBuyQty(item.remainingQty);
    setBuyStore(item.suggestedStore || '');
    setBuyBranch('');
    setBuyNotes('');
  };

  const handleUndoPurchase = async (purchaseId: string) => {
    try {
      await erpApi.undoPurchase({
        purchaseId,
        opId: `undo-buy-${purchaseId}-${Date.now()}`,
      });
      message.success('تم التراجع عن الشراء وإعادة الصنف إلى قائمة المشتريات');
      await Promise.all([loadData(), onOrdersMutated()]);
    } catch (err: any) {
      message.error(err?.message || 'تعذّر التراجع عن عملية الشراء');
    }
  };

  const executeBuy = async (
    item: ShoppingListItem,
    qty: number,
    storeName?: string,
    branch?: string,
    notes?: string
  ) => {
    setSubmittingBuy(true);
    try {
      const res = await erpApi.confirmPurchase({
        asin: item.asin,
        qty,
        storeName: storeName || item.suggestedStore,
        branch,
        notes,
        opId: `buy-${item.asin}-${Date.now()}`,
      });
      const purchaseId = res.purchase?.id;
      const msgKey = `buy-toast-${purchaseId}`;
      message.success({
        key: msgKey,
        duration: 6,
        content: (
          <Space>
            <span>
              تم تأكيد شراء {qty} قطعة من {item.nameAr}
            </span>
            {purchaseId && (
              <Button
                size="small"
                type="link"
                icon={<RollbackOutlined />}
                onClick={() => {
                  message.destroy(msgKey);
                  handleUndoPurchase(purchaseId);
                }}
              >
                تراجع
              </Button>
            )}
          </Space>
        ),
      });
      setBuyItem(null);
      setSelectedItem(null);
      await Promise.all([loadData(), onOrdersMutated()]);
    } catch (err: any) {
      message.error(err?.message || 'تعذّر تأكيد الشراء');
    } finally {
      setSubmittingBuy(false);
    }
  };

  const handleReceiptFileChange = async (key: string, file?: File) => {
    if (!file) return;
    try {
      const encoded = await readFileAsBase64(file);
      setDraftReceipts((prev) =>
        prev.map((r) =>
          r.key === key
            ? {
                ...r,
                imageBase64: encoded.base64,
                mimeType: encoded.mimeType,
                fileName: encoded.fileName,
              }
            : r
        )
      );
      message.success(`تم إرفاق الإيصال الخاص: ${file.name}`);
    } catch (err: any) {
      message.error(err?.message || 'فشل قراءة الملف');
    }
  };

  const handleSubmitVisaRound = async () => {
    const validReceipts = draftReceipts.filter((r) => Number(r.amount) > 0);
    if (validReceipts.length === 0) {
      message.warning('أدخل قيمة ريسيت واحد على الأقل');
      return;
    }
    setSubmittingVisa(true);
    try {
      const res = await erpApi.submitVisaRound({
        opId: `visa-${Date.now()}`,
        receipts: validReceipts.map((r) => ({
          amount: Number(r.amount),
          storeName: r.storeName,
          branch: r.branch,
          notes: r.notes,
          imageBase64: r.imageBase64,
          mimeType: r.mimeType,
          fileName: r.fileName,
        })),
      });
      message.success(
        `تم تقفيل جولة الفيزا (${res.roundId}) بإجمالي ${res.roundTotal.toFixed(2)} ج.م وخصمها من العهدة`
      );
      setVisaOpen(false);
      setDraftReceipts([{ key: `r-${Date.now()}`, amount: null, storeName: 'فتح الله', branch: 'سموحة', notes: '' }]);
      await loadData();
    } catch (err: any) {
      message.error(err?.message || 'تعذّر تقفيل جولة الفيزا');
    } finally {
      setSubmittingVisa(false);
    }
  };

  const columns: ColumnsType<ShoppingListItem> = [
    {
      title: 'المنتج',
      key: 'product',
      render: (_, r) => (
        <Space align="start">
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 8,
              background: r.imageColor,
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: 11,
              flexShrink: 0,
            }}
          >
            {r.asin.slice(-4)}
          </div>
          <div>
            <div style={{ fontWeight: 600 }}>{r.nameAr}</div>
            <Space size={6} wrap>
              <LtrValue value={r.asin} copyable style={{ fontSize: 12, color: '#64748b' }} />
              <a href={r.amazonLink} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                <LinkOutlined /> أمازون
              </a>
            </Space>
          </div>
        </Space>
      ),
    },
    {
      title: 'المتبقي للشراء',
      key: 'qty',
      width: 130,
      align: 'center',
      render: (_, r) => (
        <Space direction="vertical" size={0} align="center">
          <Tag color="orange" style={{ fontSize: 14, fontWeight: 700, padding: '2px 10px' }}>
            {r.remainingQty} قطعة
          </Tag>
          {r.purchasedQty > 0 && (
            <Text type="secondary" style={{ fontSize: 11 }}>
              تم شراء {r.purchasedQty} من {r.totalQty}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: 'أقرب موعد شحن',
      dataIndex: 'earliestShipBy',
      width: 130,
      render: (val: string) => <LtrValue value={val} />,
    },
    {
      title: 'المتجر المقترح',
      dataIndex: 'suggestedStore',
      width: 160,
      render: (val: string) => (
        <Tag icon={<ShopOutlined />} color="blue">
          {val || 'غير محدد'}
        </Tag>
      ),
    },
    {
      title: 'الطلبات المرتبطة',
      key: 'orders',
      width: 160,
      render: (_, r) => (
        <Button type="link" size="small" onClick={() => setSelectedItem(r)}>
          {r.linkedOrderIds.length} طلب (عرض FIFO)
        </Button>
      ),
    },
    {
      title: 'إجراء الشراء',
      key: 'actions',
      width: 220,
      render: (_, r) => (
        <Space>
          <Button
            type="primary"
            size="small"
            icon={<CheckCircleOutlined />}
            loading={submittingBuy}
            onClick={() => executeBuy(r, r.remainingQty)}
          >
            تم الكل ({r.remainingQty})
          </Button>
          <Button size="small" onClick={() => openBuyModal(r)}>
            جزئي / تفاصيل
          </Button>
        </Space>
      ),
    },
  ];

  const archiveColumns: ColumnsType<PurchaseArchiveEntry> = [
    {
      title: 'الوقت',
      dataIndex: 'timestamp',
      width: 140,
      render: (v: string) => <LtrValue value={v} style={{ fontSize: 12 }} />,
    },
    {
      title: 'النوع',
      dataIndex: 'type',
      width: 130,
      render: (t: PurchaseArchiveEntry['type']) =>
        t === 'VISA-RECEIPT' ? (
          <Tag color="purple">ريسيت فيزا</Tag>
        ) : t === 'EXTRA_EXPENSE' ? (
          <Tag color="volcano">مصروف إضافي</Tag>
        ) : (
          <Tag color="green">شراء صنف</Tag>
        ),
    },
    {
      title: 'البيان / الصنف',
      key: 'desc',
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 600 }}>
            {r.productName}{' '}
            {r.undone && (
              <Tag color="default" style={{ marginInlineStart: 6 }}>
                تم التراجع
              </Tag>
            )}
          </div>
          <Space size={8} wrap>
            {r.asin !== 'VISA-RECEIPT' && r.asin !== 'EXTRA-EXPENSE' && (
              <LtrValue value={r.asin} style={{ fontSize: 12, color: '#64748b' }} />
            )}
            {r.storeName && <Text type="secondary">{r.storeName}</Text>}
            <Text type="secondary">بواسطة: {r.purchasedByName}</Text>
          </Space>
        </div>
      ),
    },
    {
      title: 'الكمية / القيمة',
      key: 'amount',
      width: 140,
      render: (_, r) =>
        r.type === 'ITEM_PURCHASE' ? (
          <Tag color="blue">{r.qty} قطعة</Tag>
        ) : (
          <Text strong style={{ color: '#c2410c' }}>
            <LtrValue value={`${Number(r.costEgp || 0).toFixed(2)} ج.م`} />
          </Text>
        ),
    },
    {
      title: 'إجراءات',
      key: 'act',
      width: 150,
      render: (_, r) => (
        <Space>
          {r.receiptFileId && (
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => setPreviewFileId(r.receiptFileId)}
            >
              الإيصال
            </Button>
          )}
          {r.type === 'ITEM_PURCHASE' && !r.undone && (
            <Popconfirm
              title="التراجع عن عملية الشراء؟"
              description="ستعود الكمية إلى قائمة المشتريات ويعود الطلب لحالة مطلوب شراء."
              okText="نعم، تراجع"
              cancelText="إلغاء"
              onConfirm={() => handleUndoPurchase(r.id)}
            >
              <Button size="small" danger icon={<RollbackOutlined />}>
                تراجع
              </Button>
            </Popconfirm>
          )}
        </Space>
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
        message="تعذّر تحميل بيانات المشتريات"
        description={error || 'حدث خطأ أثناء الاتصال بالخادم'}
        action={
          <Button size="small" onClick={() => { onRetry(); loadData(); }}>
            إعادة المحاولة
          </Button>
        }
      />
    );
  }

  const draftTotal = draftReceipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      {/* Header + Quick KPIs */}
      <Row gutter={[12, 12]} align="middle">
        <Col xs={24} lg={14}>
          <Space direction="vertical" size={2}>
            <Title level={4} style={{ margin: 0 }}>
              قائمة المشتريات — فريق المشتريات
            </Title>
            <Text type="secondary">
              الأصناف مجمّعة تلقائياً حسب الصنف (ASIN) بترتيب الأولوية FIFO، ويُخصم المصروف الفعلي من العهدة فقط عبر ريسيتات الفيزا.
            </Text>
          </Space>
        </Col>
        <Col xs={24} lg={10} style={{ textAlign: isMobile ? 'right' : 'left' }}>
          <Space wrap>
            <Button icon={<ReloadOutlined />} onClick={loadData}>
              تحديث
            </Button>
            <Button icon={<WalletOutlined />} onClick={() => onNavigate('amazon-custody')}>
              العهدة
            </Button>
            <Button
              type="primary"
              icon={<CreditCardOutlined />}
              onClick={() => setVisaOpen(true)}
            >
              تقفيل جولة الفيزا ورفع الريسيتات
            </Button>
          </Space>
        </Col>
      </Row>

      <Row gutter={[12, 12]}>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="أصناف مطلوبة" value={items.length} prefix={<ShoppingCartOutlined />} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="إجمالي القطع المتبقية" value={totalRemainingQty} valueStyle={{ color: '#f97316' }} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="طلبات مرتبطة" value={totalActiveOrders} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="رصيد العهدة المتاح"
              value={activeCustody ? activeCustody.remainingBalance : 0}
              precision={2}
              suffix="ج.م"
              valueStyle={{
                color: !activeCustody || activeCustody.remainingBalance < 500 ? '#dc2626' : '#16a34a',
              }}
            />
          </Card>
        </Col>
      </Row>

      {/* Toolbar */}
      <Card size="small">
        <Row gutter={[12, 12]} align="middle" justify="space-between">
          <Col xs={24} md={8}>
            <Segmented
              block={isMobile}
              value={tab}
              onChange={(v) => setTab(v as 'list' | 'archive')}
              options={[
                { label: `قائمة الشراء (${items.length})`, value: 'list' },
                { label: `سجل المشتريات والريسيتات (${archive.length})`, value: 'archive' },
              ]}
            />
          </Col>
          {tab === 'list' && (
            <Col xs={24} md={16}>
              <Space wrap style={{ width: '100%', justifyContent: isMobile ? 'flex-start' : 'flex-end' }}>
                <Input
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder="بحث باسم المنتج أو ASIN أو رقم الطلب..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  style={{ width: isMobile ? '100%' : 260 }}
                />
                {stores.length > 0 && (
                  <Space size={4} wrap>
                    <Tag.CheckableTag
                      checked={storeFilter === 'ALL'}
                      onChange={() => setStoreFilter('ALL')}
                    >
                      كل المتاجر
                    </Tag.CheckableTag>
                    {stores.map((st) => (
                      <Tag.CheckableTag
                        key={st}
                        checked={storeFilter === st}
                        onChange={() => setStoreFilter(st)}
                      >
                        {st}
                      </Tag.CheckableTag>
                    ))}
                  </Space>
                )}
              </Space>
            </Col>
          )}
        </Row>
      </Card>

      {/* Tab 1: Active Shopping List */}
      {tab === 'list' && (
        <>
          {filteredItems.length === 0 ? (
            <Card>
              <Empty
                description={
                  items.length === 0
                    ? 'لا توجد أصناف مطلوبة للشراء حالياً — كل الطلبات منجزة!'
                    : 'لا توجد نتائج مطابقة للبحث'
                }
              />
            </Card>
          ) : isMobile ? (
            <Space direction="vertical" size={12} style={{ width: '100%', paddingBottom: 72 }}>
              {filteredItems.map((it) => (
                <Card
                  key={it.asin}
                  size="small"
                  style={{ borderRadius: 12, borderInlineStart: '4px solid #f97316' }}
                >
                  <Space direction="vertical" size={8} style={{ width: '100%' }}>
                    <Row justify="space-between" align="top" wrap={false}>
                      <Col flex="auto">
                        <Text strong style={{ fontSize: 15 }}>
                          {it.nameAr}
                        </Text>
                        <div>
                          <LtrValue value={it.asin} copyable style={{ fontSize: 12, color: '#64748b' }} />
                        </div>
                      </Col>
                      <Col>
                        <Badge
                          count={`${it.remainingQty} قطعة`}
                          style={{ backgroundColor: '#f97316', fontWeight: 700, fontSize: 13 }}
                        />
                      </Col>
                    </Row>
                    <Space size={6} wrap>
                      <Tag icon={<ShopOutlined />} color="blue">
                        {it.suggestedStore}
                      </Tag>
                      <Tag>
                        شحن قبل: <LtrValue value={it.earliestShipBy} />
                      </Tag>
                      <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setSelectedItem(it)}>
                        {it.linkedOrderIds.length} طلب
                      </Button>
                    </Space>
                    {it.opsNotes && (
                      <Alert type="info" showIcon message={it.opsNotes} style={{ padding: '4px 10px' }} />
                    )}
                    <Row gutter={8}>
                      <Col span={14}>
                        <Button
                          type="primary"
                          block
                          size="large"
                          icon={<CheckCircleOutlined />}
                          loading={submittingBuy}
                          onClick={() => executeBuy(it, it.remainingQty)}
                        >
                          تم شراء الكل ({it.remainingQty})
                        </Button>
                      </Col>
                      <Col span={10}>
                        <Button block size="large" onClick={() => openBuyModal(it)}>
                          شراء جزئي
                        </Button>
                      </Col>
                    </Row>
                  </Space>
                </Card>
              ))}
            </Space>
          ) : (
            <Card bodyStyle={{ padding: 0 }}>
              <Table
                rowKey="asin"
                columns={columns}
                dataSource={filteredItems}
                pagination={{ pageSize: 15, showSizeChanger: true }}
              />
            </Card>
          )}
        </>
      )}

      {/* Tab 2: Purchases & Visa Receipts Archive */}
      {tab === 'archive' && (
        <Card bodyStyle={{ padding: 0 }}>
          <Table
            rowKey="id"
            columns={archiveColumns}
            dataSource={archive}
            pagination={{ pageSize: 15, showSizeChanger: true }}
            locale={{ emptyText: 'لا توجد حركات مشتريات مسجلة بعد' }}
          />
        </Card>
      )}

      {/* Linked Orders FIFO Drawer */}
      <Drawer
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem ? `تفاصيل الصنف وتوزيع FIFO — ${selectedItem.nameAr}` : ''}
        width={480}
      >
        {selectedItem && (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="ASIN">
                <LtrValue value={selectedItem.asin} copyable />
              </Descriptions.Item>
              <Descriptions.Item label="الاسم بالإنجليزية">{selectedItem.nameEn}</Descriptions.Item>
              <Descriptions.Item label="المتجر المقترح">{selectedItem.suggestedStore}</Descriptions.Item>
              <Descriptions.Item label="المتبقي / الإجمالي">
                {selectedItem.remainingQty} من {selectedItem.totalQty} قطعة
              </Descriptions.Item>
              {selectedItem.opsNotes && (
                <Descriptions.Item label="ملاحظات التشغيل">{selectedItem.opsNotes}</Descriptions.Item>
              )}
            </Descriptions>

            <Title level={5} style={{ margin: 0 }}>
              الطلبات المرتبطة (تُوزّع الكمية المشتراة تلقائياً بالترتيب التالي FIFO)
            </Title>
            <Table
              rowKey="docId"
              size="small"
              pagination={false}
              dataSource={selectedItem.linkedOrders}
              columns={[
                {
                  title: 'رقم الطلب',
                  dataIndex: 'orderId',
                  render: (v: string) => <LtrValue value={v} copyable />,
                },
                {
                  title: 'الشحن قبل',
                  dataIndex: 'shipBy',
                  render: (v: string) => <LtrValue value={v} />,
                },
                {
                  title: 'المتبقي',
                  key: 'rem',
                  render: (_, lo) => `${lo.remainingQty} / ${lo.qty}`,
                },
              ]}
            />
          </Space>
        )}
      </Drawer>

      {/* Partial / Detailed Purchase Modal */}
      <Modal
        open={Boolean(buyItem)}
        onCancel={() => setBuyItem(null)}
        title={buyItem ? `تأكيد شراء — ${buyItem.nameAr}` : ''}
        okText="تأكيد الشراء"
        cancelText="إلغاء"
        confirmLoading={submittingBuy}
        onOk={() => buyItem && executeBuy(buyItem, buyQty, buyStore, buyBranch, buyNotes)}
      >
        {buyItem && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Alert
              type="info"
              showIcon
              message={`المتبقي المطلوب: ${buyItem.remainingQty} قطعة — سيتم توزيع الكمية تلقائياً بنظام FIFO على ${buyItem.linkedOrderIds.length} طلب.`}
            />
            <div>
              <Text strong>الكمية المشتراة فعلياً</Text>
              <InputNumber
                min={1}
                max={buyItem.remainingQty}
                value={buyQty}
                onChange={(v) => setBuyQty(Number(v || 1))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </div>
            <div>
              <Text strong>المتجر</Text>
              <Input
                value={buyStore}
                onChange={(e) => setBuyStore(e.target.value)}
                placeholder="مثال: فتح الله"
                style={{ marginTop: 4 }}
              />
            </div>
            <div>
              <Text strong>الفرع (اختياري)</Text>
              <Input
                value={buyBranch}
                onChange={(e) => setBuyBranch(e.target.value)}
                placeholder="مثال: سموحة"
                style={{ marginTop: 4 }}
              />
            </div>
            <div>
              <Text strong>ملاحظات (اختياري)</Text>
              <Input.TextArea
                rows={2}
                value={buyNotes}
                onChange={(e) => setBuyNotes(e.target.value)}
              />
            </div>
          </Space>
        )}
      </Modal>

      {/* Visa Receipts Round Modal */}
      <Modal
        open={visaOpen}
        onCancel={() => setVisaOpen(false)}
        title="تقفيل جولة الفيزا ورفع الريسيتات (مستندات خاصة)"
        width={680}
        okText={`تأكيد وتقفيل الجولة (${draftTotal.toFixed(2)} ج.م)`}
        cancelText="إلغاء"
        confirmLoading={submittingVisa}
        onOk={handleSubmitVisaRound}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          {!activeCustody ? (
            <Alert
              type="warning"
              showIcon
              message="لا توجد عهدة مفتوحة حالياً — يجب شحن عهدة من الإدارة أولاً قبل تقفيل جولة الفيزا."
            />
          ) : (
            <Alert
              type="info"
              showIcon
              message={
                <span>
                  العهدة المفتوحة الحالية: <LtrValue value={activeCustody.id} /> · الرصيد المتاح:{' '}
                  <strong>{activeCustody.remainingBalance.toFixed(2)} ج.م</strong> · جميع صور الريسيتات تُحفظ بشكل خاص (PRIVATE).
                </span>
              }
            />
          )}

          {draftReceipts.map((r, idx) => (
            <Card
              key={r.key}
              size="small"
              title={`ريسيت #${idx + 1}`}
              extra={
                draftReceipts.length > 1 && (
                  <Tooltip title="حذف الريسيت">
                    <Button
                      size="small"
                      danger
                      type="text"
                      icon={<DeleteOutlined />}
                      onClick={() => setDraftReceipts((prev) => prev.filter((x) => x.key !== r.key))}
                    />
                  </Tooltip>
                )
              }
            >
              <Row gutter={[8, 8]}>
                <Col xs={24} sm={8}>
                  <Text strong>المبلغ (ج.م) *</Text>
                  <InputNumber
                    min={0.5}
                    step={10}
                    precision={2}
                    value={r.amount}
                    onChange={(v) =>
                      setDraftReceipts((prev) =>
                        prev.map((x) => (x.key === r.key ? { ...x, amount: v } : x))
                      )
                    }
                    placeholder="0.00"
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </Col>
                <Col xs={12} sm={8}>
                  <Text strong>السوبر ماركت</Text>
                  <Input
                    value={r.storeName}
                    onChange={(e) =>
                      setDraftReceipts((prev) =>
                        prev.map((x) => (x.key === r.key ? { ...x, storeName: e.target.value } : x))
                      )
                    }
                    style={{ marginTop: 4 }}
                  />
                </Col>
                <Col xs={12} sm={8}>
                  <Text strong>الفرع</Text>
                  <Input
                    value={r.branch}
                    onChange={(e) =>
                      setDraftReceipts((prev) =>
                        prev.map((x) => (x.key === r.key ? { ...x, branch: e.target.value } : x))
                      )
                    }
                    style={{ marginTop: 4 }}
                  />
                </Col>
                <Col xs={24} sm={14}>
                  <Input
                    placeholder="ملاحظات اختيارية"
                    value={r.notes}
                    onChange={(e) =>
                      setDraftReceipts((prev) =>
                        prev.map((x) => (x.key === r.key ? { ...x, notes: e.target.value } : x))
                      )
                    }
                  />
                </Col>
                <Col xs={24} sm={10}>
                  <label style={{ display: 'inline-block', width: '100%' }}>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      style={{ display: 'none' }}
                      onChange={(e) => handleReceiptFileChange(r.key, e.target.files?.[0])}
                    />
                    <Button block icon={<UploadOutlined />} type={r.fileName ? 'dashed' : 'default'}>
                      {r.fileName ? `مرفق: ${r.fileName.slice(0, 14)}` : 'إرفاق صورة الريسيت'}
                    </Button>
                  </label>
                </Col>
              </Row>
            </Card>
          ))}

          <Button
            type="dashed"
            block
            icon={<PlusOutlined />}
            onClick={() =>
              setDraftReceipts((prev) => [
                ...prev,
                { key: `r-${Date.now()}`, amount: null, storeName: 'فتح الله', branch: '', notes: '' },
              ])
            }
          >
            إضافة ريسيت آخر في نفس الجولة
          </Button>
        </Space>
      </Modal>

      <PrivateFilePreviewModal
        fileId={previewFileId}
        title="معاينة ريسيت جولة الشراء"
        onClose={() => setPreviewFileId(null)}
      />
    </Space>
  );
};
