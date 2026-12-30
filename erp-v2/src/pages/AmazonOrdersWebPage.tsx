import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Dropdown,
  Image,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CopyOutlined,
  ExclamationCircleFilled,
  LinkOutlined,
  MoreOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SearchOutlined,
  ShoppingCartOutlined,
  SyncOutlined,
  TrophyOutlined,
} from '@ant-design/icons';
import { AmazonOrder, OrderStatus, ReviewQueueItem, UiSimState } from '../types/erp';
import { makeProductVisual } from '../data/mockData';
import { StateGuard } from '../components/StateGuard';
import { LtrValue } from '../components/LtrValue';
import { notifySuccessWithUndo } from '../utils/undoNotify';
import { formatArabicCount } from '../utils/arabicText';

const { Text, Title } = Typography;

const STATUS_COLOR: Record<OrderStatus, string> = {
  'قيد المراجعة': 'orange',
  'متوفر بالمخزن': 'green',
  'مطلوب شراء': 'blue',
  'تم الشراء': 'cyan',
  'تم الاستلام بالمخزن': 'purple',
  'ملغي': 'red',
};

const STORE_OPTIONS = [
  'فتح الله — سموحة',
  'فتح الله — جليم',
  'كارفور — سيتي سنتر',
  'سبينيس — جرين بلازا',
  'المخزن الرئيسي',
];

interface AmazonOrdersWebPageProps {
  orders: AmazonOrder[];
  reviewQueue?: ReviewQueueItem[];
  simState: UiSimState;
  onRetry: () => void;
  onDecideOrder: (
    id: string,
    status: OrderStatus,
    note?: string,
    store?: string
  ) => Promise<AmazonOrder | null> | void;
  onUndoOrder?: (
    id: string,
    targetStatus: OrderStatus,
    expectedVersion: number
  ) => Promise<AmazonOrder | null>;
  onBulkDecide: (ids: string[], status: OrderStatus) => void;
  onIngestSamples?: () => Promise<void>;
  onResolveReviewItem?: (id: string) => Promise<void>;
  onRefreshOrders?: () => Promise<void>;
  initialSelectedOrderId?: string;
}

export const AmazonOrdersWebPage: React.FC<AmazonOrdersWebPageProps> = ({
  orders,
  reviewQueue = [],
  simState,
  onRetry,
  onDecideOrder,
  onUndoOrder,
  onBulkDecide,
  onIngestSamples,
  onResolveReviewItem,
  onRefreshOrders,
  initialSelectedOrderId,
}) => {
  const [ingesting, setIngesting] = useState(false);
  const [reviewDrawerOpen, setReviewDrawerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('قيد المراجعة');
  const [drawerOrderId, setDrawerOrderId] = useState<string | null>(
    initialSelectedOrderId ?? null
  );
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [leavingIds, setLeavingIds] = useState<string[]>([]);
  const [draftNote, setDraftNote] = useState<string>('');
  const [draftStore, setDraftStore] = useState<string>('');
  const [pendingCancelIds, setPendingCancelIds] = useState<string[] | null>(null);

  useEffect(() => {
    if (initialSelectedOrderId) {
      setDrawerOrderId(initialSelectedOrderId);
    }
  }, [initialSelectedOrderId]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'الكل' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderId.toLowerCase().includes(q) ||
        o.asin.toLowerCase().includes(q) ||
        o.nameAr.toLowerCase().includes(q) ||
        o.nameEn.toLowerCase().includes(q) ||
        o.suggestedStore.toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  const activeOrder = useMemo(() => {
    if (!drawerOrderId) return null;
    return orders.find((o) => o.id === drawerOrderId) ?? null;
  }, [orders, drawerOrderId]);

  const openOrderDrawer = (record: AmazonOrder) => {
    setDrawerOrderId(record.id);
    setDraftNote(record.opsNotes);
    setDraftStore(record.suggestedStore);
  };

  const applyDecision = (order: AmazonOrder, nextStatus: OrderStatus) => {
    const prevStatus = order.status;
    const prevNote = order.opsNotes;
    const prevStore = order.suggestedStore;
    const noteToSave = drawerOrderId === order.id ? draftNote : order.opsNotes;
    const storeToSave =
      drawerOrderId === order.id && draftStore ? draftStore : order.suggestedStore;

    const willLeaveList = statusFilter !== 'الكل' && nextStatus !== statusFilter;

    const commit = async () => {
      const updated = await onDecideOrder(order.id, nextStatus, noteToSave, storeToSave);
      setLeavingIds((prev) => prev.filter((x) => x !== order.id));
      setSelectedRowKeys((prev) => prev.filter((k) => k !== order.id));
      if (willLeaveList && drawerOrderId === order.id) {
        setDrawerOrderId(null);
      }
      if (updated === null) return;
      const undoVersion = Number(updated?.version || Number(order.version || 1) + 1);
      notifySuccessWithUndo(
        `تم تحديث الحالة إلى «${nextStatus}»`,
        order.nameAr,
        () => {
          if (onUndoOrder) {
            onUndoOrder(order.id, prevStatus, undoVersion);
          } else {
            onDecideOrder(order.id, prevStatus, prevNote, prevStore);
          }
        }
      );
    };

    if (willLeaveList) {
      setLeavingIds((prev) => [...prev, order.id]);
      window.setTimeout(commit, 190);
    } else {
      commit();
    }
  };

  const applyBulkDecision = (ids: string[], nextStatus: OrderStatus) => {
    if (!ids.length) return;
    const snapshots = orders
      .filter((o) => ids.includes(o.id))
      .map((o) => ({ id: o.id, status: o.status, note: o.opsNotes, store: o.suggestedStore }));

    const willLeaveList = statusFilter !== 'الكل' && nextStatus !== statusFilter;
    const commit = () => {
      onBulkDecide(ids, nextStatus);
      setLeavingIds((prev) => prev.filter((x) => !ids.includes(x)));
      setSelectedRowKeys([]);
      notifySuccessWithUndo(
        `تم تحديث ${formatArabicCount(ids.length, 'طلب', 'طلبين', 'طلبات', 'طلباً')} إلى «${nextStatus}»`,
        'يمكنك التراجع فوراً واستعادة الحالة السابقة.',
        () => {
          for (const snap of snapshots) {
            onDecideOrder(snap.id, snap.status, snap.note, snap.store);
          }
        }
      );
    };

    if (willLeaveList) {
      setLeavingIds((prev) => [...prev, ...ids]);
      window.setTimeout(commit, 190);
    } else {
      commit();
    }
  };

  const countsByStatus = useMemo(() => {
    const map: Record<string, number> = { الكل: orders.length };
    for (const o of orders) {
      map[o.status] = (map[o.status] ?? 0) + 1;
    }
    return map;
  }, [orders]);

  // Balanced column widths: fits 100% cleanly on 1366px and 1440px WITHOUT any horizontal scroll
  const columns: ColumnsType<AmazonOrder> = [
    {
      title: 'رقم الطلب',
      dataIndex: 'orderId',
      key: 'orderId',
      width: 192,
      render: (orderId: string) => (
        <LtrValue value={orderId} mono strong copyable copyLabel="نسخ رقم الطلب" />
      ),
    },
    {
      title: 'المنتج',
      key: 'product',
      render: (_, record) => (
        <Space align="start" size={10}>
          <img
            src={makeProductVisual(record.imageColor, record.asin, record.imageLabel)}
            alt={record.nameAr}
            style={{
              width: 42,
              height: 42,
              borderRadius: 8,
              objectFit: 'cover',
              flexShrink: 0,
            }}
          />
          <div style={{ minWidth: 0 }}>
            <Text strong style={{ display: 'block', lineHeight: 1.35 }}>
              {record.nameAr}
            </Text>
            <Space size={6} wrap style={{ marginTop: 2 }}>
              <Tag style={{ margin: 0, fontSize: 11 }}>
                <LtrValue value={record.asin} mono />
              </Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>
                المخزن: {record.warehouseStock > 0 ? `متاح ${record.warehouseStock}` : 'غير متوفر'}
              </Text>
            </Space>
          </div>
        </Space>
      ),
    },
    {
      title: 'الكمية',
      dataIndex: 'qty',
      key: 'qty',
      width: 72,
      align: 'center',
      sorter: (a, b) => a.qty - b.qty,
      render: (qty: number) => (
        <Tag color="orange" style={{ fontWeight: 800, fontSize: 13, margin: 0 }}>
          <LtrValue value={`×${qty}`} strong />
        </Tag>
      ),
    },
    {
      title: 'موعد الشحن',
      dataIndex: 'shipBy',
      key: 'shipBy',
      width: 108,
      sorter: (a, b) => a.shipBy.localeCompare(b.shipBy),
      render: (v: string) => <LtrValue value={v} />,
    },
    {
      title: 'الحالة',
      dataIndex: 'status',
      key: 'status',
      width: 122,
      sorter: (a, b) => a.status.localeCompare(b.status, 'ar'),
      render: (status: OrderStatus) => (
        <Tag key={status} color={STATUS_COLOR[status]} className="erp-status-pop" style={{ margin: 0 }}>
          {status}
        </Tag>
      ),
    },
    {
      title: 'قرار سريع',
      key: 'quickActions',
      width: 126,
      render: (_, record) => (
        <div
          className="table-quick-actions"
          onClick={(e) => e.stopPropagation()}
        >
          <Tooltip title="مطلوب شراء">
            <Button
              size="small"
              type="primary"
              icon={<ShoppingCartOutlined />}
              onClick={() => applyDecision(record, 'مطلوب شراء')}
            />
          </Tooltip>
          <Tooltip title="متوفر بالمخزن">
            <Button
              size="small"
              style={{ borderColor: '#16a34a', color: '#16a34a' }}
              icon={<CheckCircleOutlined />}
              onClick={() => applyDecision(record, 'متوفر بالمخزن')}
            />
          </Tooltip>
          <Tooltip title="إلغاء الطلب">
            <Button
              size="small"
              danger
              icon={<CloseCircleOutlined />}
              onClick={() => setPendingCancelIds([record.id])}
            />
          </Tooltip>
        </div>
      ),
    },
  ];

  const allPendingFinished =
    statusFilter === 'قيد المراجعة' &&
    filteredOrders.length === 0 &&
    !search.trim();

  return (
    <StateGuard
      simState={simState}
      onRetry={onRetry}
      emptyTitle="لا توجد طلبات أمازون مطابقة"
      emptyDescription="جرّب تغيير الفلتر أو البحث برقم طلب آخر."
    >
      <Space direction="vertical" size={14} style={{ width: '100%' }} className="erp-panel-enter">
        {/* Search & Filter Toolbar */}
        <Card styles={{ body: { padding: '14px 18px' } }}>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
              <Space direction="vertical" size={0}>
                <Title level={4} style={{ margin: 0 }}>
                  طلبات أمازون
                </Title>
                <Text type="secondary" style={{ fontSize: 12.5 }}>
                  اضغط على أي طلب لفتح لوحة التفاصيل الكاملة، أو نفّذ القرارات مباشرة من الجدول
                </Text>
              </Space>

              <Space wrap>
                <Input
                  allowClear
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث برقم الطلب، ASIN، أو اسم المنتج..."
                  prefix={<SearchOutlined />}
                  style={{ width: 260, maxWidth: '100%' }}
                />
                {onIngestSamples && (
                  <Button
                    type="primary"
                    icon={<SyncOutlined spin={ingesting} />}
                    loading={ingesting}
                    onClick={async () => {
                      setIngesting(true);
                      try {
                        await onIngestSamples();
                      } finally {
                        setIngesting(false);
                      }
                    }}
                  >
                    سحب نماذج إيميلات
                  </Button>
                )}
                {onRefreshOrders && (
                  <Button icon={<ReloadOutlined />} onClick={() => onRefreshOrders()}>
                    تحديث
                  </Button>
                )}
                <Button
                  danger={reviewQueue.length > 0}
                  icon={<ExclamationCircleFilled />}
                  onClick={() => setReviewDrawerOpen(true)}
                >
                  يحتاج مراجعة ({reviewQueue.length})
                </Button>
              </Space>
            </Space>

            <Segmented
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(String(val));
                setSelectedRowKeys([]);
              }}
              options={[
                { label: `قيد المراجعة (${countsByStatus['قيد المراجعة'] ?? 0})`, value: 'قيد المراجعة' },
                { label: `مطلوب شراء (${countsByStatus['مطلوب شراء'] ?? 0})`, value: 'مطلوب شراء' },
                { label: `متوفر بالمخزن (${countsByStatus['متوفر بالمخزن'] ?? 0})`, value: 'متوفر بالمخزن' },
                { label: `تم الشراء (${countsByStatus['تم الشراء'] ?? 0})`, value: 'تم الشراء' },
                { label: `الكل (${countsByStatus['الكل'] ?? 0})`, value: 'الكل' },
              ]}
            />
          </Space>
        </Card>

        {/* Bulk Selection Action Bar */}
        {selectedRowKeys.length > 0 && (
          <div className="erp-bulk-bar">
            <Space>
              <Text strong>
                تم تحديد{' '}
                {formatArabicCount(selectedRowKeys.length, 'طلب', 'طلبين', 'طلبات', 'طلباً')}
              </Text>
              <Button size="small" type="link" onClick={() => setSelectedRowKeys([])}>
                إلغاء التحديد
              </Button>
            </Space>
            <Space wrap>
              <Button
                type="primary"
                size="small"
                icon={<ShoppingCartOutlined />}
                onClick={() => applyBulkDecision(selectedRowKeys.map(String), 'مطلوب شراء')}
              >
                تحويل الكل لـ «مطلوب شراء»
              </Button>
              <Button
                size="small"
                style={{ borderColor: '#16a34a', color: '#16a34a', fontWeight: 700 }}
                icon={<CheckCircleOutlined />}
                onClick={() => applyBulkDecision(selectedRowKeys.map(String), 'متوفر بالمخزن')}
              >
                تحديد كـ «متوفر بالمخزن»
              </Button>
              <Button
                danger
                size="small"
                icon={<CloseCircleOutlined />}
                onClick={() => setPendingCancelIds(selectedRowKeys.map(String))}
              >
                إلغاء المحدد
              </Button>
            </Space>
          </div>
        )}

        {/* Full-Width Orders Table (0 horizontal scroll on 1366px and 1440px!) */}
        {allPendingFinished ? (
          <Card>
            <div className="erp-all-done-card">
              <TrophyOutlined style={{ fontSize: 40, color: '#16a34a', marginBottom: 8 }} />
              <Title level={4} style={{ margin: '0 0 6px', color: '#15803d' }}>
                أنجزت كل مهامك في مراجعة الطلبات!
              </Title>
              <Text type="secondary" style={{ display: 'block', marginBottom: 14 }}>
                لا توجد طلبات متبقية قيد المراجعة حالياً.
              </Text>
              <Button type="primary" onClick={() => setStatusFilter('الكل')}>
                عرض جميع الطلبات ({orders.length})
              </Button>
            </div>
          </Card>
        ) : (
          <Card styles={{ body: { padding: 0 } }}>
            <Table<AmazonOrder>
              rowKey="id"
              columns={columns}
              dataSource={filteredOrders}
              size="middle"
              rowSelection={{
                selectedRowKeys,
                onChange: setSelectedRowKeys,
              }}
              pagination={{
                defaultPageSize: 10,
                showSizeChanger: true,
                pageSizeOptions: ['5', '10', '25', '50'],
                showTotal: (total, range) => (
                  <span>
                    عرض <LtrValue value={`${range[0]}-${range[1]}`} /> من{' '}
                    <LtrValue value={total} /> طلب
                  </span>
                ),
              }}
              rowClassName={(record) => {
                const classes = [];
                if (activeOrder?.id === record.id) classes.push('erp-row-selected');
                if (leavingIds.includes(record.id)) classes.push('erp-row-leaving');
                return classes.join(' ');
              }}
              onRow={(record) => ({
                onClick: () => openOrderDrawer(record),
                style: { cursor: 'pointer' },
              })}
            />
          </Card>
        )}
      </Space>

      {/* Slide-Over Detail Drawer with Fixed Decision Footer */}
      <Drawer
        placement="left"
        width={430}
        open={activeOrder !== null}
        onClose={() => setDrawerOrderId(null)}
        title={
          activeOrder && (
            <Space>
              <Text strong>تفاصيل الطلب</Text>
              <Tag color={STATUS_COLOR[activeOrder.status]} className="erp-status-pop">
                {activeOrder.status}
              </Tag>
            </Space>
          )
        }
        extra={
          activeOrder && (
            <Dropdown
              menu={{
                items: [
                  {
                    key: 'copy',
                    icon: <CopyOutlined />,
                    label: 'نسخ رقم الطلب',
                    onClick: () => {
                      navigator.clipboard?.writeText(activeOrder.orderId);
                      message.success(`تم نسخ: ${activeOrder.orderId}`);
                    },
                  },
                  {
                    key: 'amazon',
                    icon: <LinkOutlined />,
                    label: 'فتح صفحة المنتج على أمازون مصر',
                    onClick: () =>
                      window.open(
                        `https://www.amazon.eg/dp/${activeOrder.asin}`,
                        '_blank',
                        'noopener,noreferrer'
                      ),
                  },
                ],
              }}
            >
              <Button type="text" icon={<MoreOutlined />} />
            </Dropdown>
          )
        }
        footer={
          activeOrder && (
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              <Button
                type="primary"
                block
                size="large"
                icon={<ShoppingCartOutlined />}
                onClick={() => applyDecision(activeOrder, 'مطلوب شراء')}
              >
                مطلوب شراء (فريق المشتريات)
              </Button>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Button
                  block
                  style={{
                    borderColor: '#16a34a',
                    color: '#16a34a',
                    fontWeight: 700,
                  }}
                  icon={<CheckCircleOutlined />}
                  onClick={() => applyDecision(activeOrder, 'متوفر بالمخزن')}
                >
                  متوفر بالمخزن
                </Button>
                <Button
                  danger
                  block
                  icon={<CloseCircleOutlined />}
                  onClick={() => setPendingCancelIds([activeOrder.id])}
                >
                  إلغاء الطلب
                </Button>
              </div>
              {activeOrder.status !== 'قيد المراجعة' && (
                <Button
                  type="dashed"
                  block
                  size="small"
                  icon={<RollbackOutlined />}
                  onClick={() => applyDecision(activeOrder, 'قيد المراجعة')}
                >
                  إرجاع إلى «قيد المراجعة»
                </Button>
              )}
            </Space>
          )
        }
      >
        {activeOrder && (
          <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <Image
                width={88}
                height={88}
                style={{ borderRadius: 12, objectFit: 'cover' }}
                src={makeProductVisual(
                  activeOrder.imageColor,
                  activeOrder.asin,
                  activeOrder.imageLabel
                )}
                alt={activeOrder.nameAr}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <Text strong style={{ fontSize: 15, display: 'block' }}>
                  {activeOrder.nameAr}
                </Text>
                <Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginTop: 2 }}>
                  {activeOrder.nameEn}
                </Text>
                <Space size={6} style={{ marginTop: 6 }} wrap>
                  <Tag color="orange">
                    السعر المتوقع: <LtrValue value={activeOrder.unitPriceEgp} strong /> ج.م
                  </Tag>
                  <Tag>
                    الكمية: <LtrValue value={`×${activeOrder.qty}`} strong />
                  </Tag>
                </Space>
              </div>
            </div>

            {activeOrder.warehouseStock >= activeOrder.qty && (
              <Alert
                type="success"
                showIcon
                message={`متوفر بالمخزن الرئيسي (${activeOrder.warehouseStock} قطعة)`}
              />
            )}

            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="رقم الطلب">
                <LtrValue value={activeOrder.orderId} mono strong copyable />
              </Descriptions.Item>
              <Descriptions.Item label="ASIN">
                <LtrValue value={activeOrder.asin} mono copyable />
              </Descriptions.Item>
              <Descriptions.Item label="تاريخ الطلب">
                <LtrValue value={activeOrder.orderDate} />
              </Descriptions.Item>
              <Descriptions.Item label="موعد الشحن">
                <LtrValue value={activeOrder.shipBy} strong />
              </Descriptions.Item>
              {activeOrder.decidedByName && (
                <Descriptions.Item label="آخر قرار بواسطة">
                  {activeOrder.decidedByName} (<LtrValue value={activeOrder.decidedAt || ''} />)
                </Descriptions.Item>
              )}
            </Descriptions>

            <div>
              <Text strong style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>
                المتجر المقترح لفريق المشتريات
              </Text>
              <Select
                style={{ width: '100%' }}
                value={draftStore || activeOrder.suggestedStore}
                onChange={setDraftStore}
                options={STORE_OPTIONS.map((s) => ({ label: s, value: s }))}
              />
            </div>

            <div>
              <Text strong style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>
                ملاحظة العميل / التشغيل
              </Text>
              <Input.TextArea
                rows={3}
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="أضف ملاحظة لفريق المشتريات أو التغليف..."
              />
            </div>
          </Space>
        )}
      </Drawer>

      {/* Confirmation Modal for Single OR Bulk Cancel */}
      <Modal
        open={pendingCancelIds !== null}
        onCancel={() => setPendingCancelIds(null)}
        centered
        width={400}
        title={
          <Space>
            <ExclamationCircleFilled style={{ color: '#dc2626' }} />
            <span>
              {pendingCancelIds && pendingCancelIds.length > 1
                ? 'تأكيد الإلغاء الجماعي للطلبات'
                : 'تأكيد إلغاء الطلب'}
            </span>
          </Space>
        }
        footer={[
          <Button key="back" onClick={() => setPendingCancelIds(null)}>
            تراجع
          </Button>,
          <Button
            key="confirm"
            type="primary"
            danger
            onClick={() => {
              const ids = pendingCancelIds ?? [];
              setPendingCancelIds(null);
              if (ids.length === 1) {
                const target = orders.find((o) => o.id === ids[0]);
                if (target) applyDecision(target, 'ملغي');
              } else if (ids.length > 1) {
                applyBulkDecision(ids, 'ملغي');
              }
            }}
          >
            {pendingCancelIds && pendingCancelIds.length > 1
              ? `نعم، إلغاء ${formatArabicCount(pendingCancelIds.length, 'طلب', 'طلبين', 'طلبات', 'طلباً')}`
              : 'نعم، تأكيد الإلغاء'}
          </Button>,
        ]}
      >
        <Text>
          {pendingCancelIds && pendingCancelIds.length > 1
            ? `هل أنت متأكد من إلغاء ${formatArabicCount(pendingCancelIds.length, 'طلب', 'طلبين', 'طلبات', 'طلباً')} محددة؟ يمكنك التراجع فوراً من إشعار النجاح بعد الإلغاء.`
            : 'هل أنت متأكد من إلغاء هذا الطلب؟ يمكنك التراجع من إشعار النجاح بعد الإلغاء.'}
        </Text>
      </Modal>
      {/* Needs Review Queue Drawer (No email ever silently ignored) */}
      <Drawer
        placement="left"
        width={460}
        open={reviewDrawerOpen}
        onClose={() => setReviewDrawerOpen(false)}
        title={`إيميلات تحتاج مراجعة (${reviewQueue.length})`}
      >
        {reviewQueue.length === 0 ? (
          <Alert
            type="success"
            showIcon
            message="لا توجد إيميلات معلقة للمراجعة"
            description="تمت قراءة جميع الإيميلات المستلمة بالكامل دون نقص."
          />
        ) : (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {reviewQueue.map((item) => (
              <Card key={item.id} size="small" style={{ borderRight: '3px solid #dc2626' }}>
                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                  <Space style={{ justifyContent: 'space-between', width: '100%' }} wrap>
                    <Text strong>{item.subject}</Text>
                    <Tag color="red">{item.status}</Tag>
                  </Space>
                  <Alert type="warning" showIcon message={item.reasonAr} />
                  {item.orderId && (
                    <Text style={{ fontSize: 12 }}>
                      رقم الطلب: <LtrValue value={item.orderId} mono strong copyable />
                    </Text>
                  )}
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    تاريخ الاستلام: <LtrValue value={item.receivedAt} />
                  </Text>
                  {onResolveReviewItem && (
                    <Button
                      size="small"
                      type="primary"
                      onClick={() => onResolveReviewItem(item.id)}
                    >
                      تمت المراجعة اليدوية
                    </Button>
                  )}
                </Space>
              </Card>
            ))}
          </Space>
        )}
      </Drawer>
    </StateGuard>
  );
};
