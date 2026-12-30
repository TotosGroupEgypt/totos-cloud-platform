import React, { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Progress,
  Segmented,
  Space,
  Tag,
  Typography,
  message,
  theme,
} from 'antd';
import {
  CalendarOutlined,
  CheckCircleFilled,
  ClockCircleFilled,
  CloseCircleOutlined,
  EditOutlined,
  ExclamationCircleFilled,
  HomeOutlined,
  InboxOutlined,
  LeftOutlined,
  MessageOutlined,
  RightOutlined,
  RollbackOutlined,
  ShopOutlined,
  ShoppingCartOutlined,
  ThunderboltOutlined,
  WalletOutlined,
  ZoomInOutlined,
} from '@ant-design/icons';
import {
  ActiveRoute,
  AmazonOrder,
  OrderStatus,
  UiSimState,
  UserRole,
} from '../types/erp';
import { makeProductVisual } from '../data/mockData';
import { StateGuard } from '../components/StateGuard';
import { LtrValue } from '../components/LtrValue';

const { Text, Title } = Typography;

const REFERENCE_TODAY = '2026-12-29';

function getShipByBadge(shipBy: string): {
  label: string;
  bg: string;
  border: string;
  color: string;
  urgent: boolean;
} {
  const target = new Date(`${shipBy}T00:00:00Z`).getTime();
  const today = new Date(`${REFERENCE_TODAY}T00:00:00Z`).getTime();
  const diff = Math.round((target - today) / 86400000);

  if (diff < 0) {
    return {
      label: `متأخر (${shipBy})`,
      bg: '#fee2e2',
      border: '#dc2626',
      color: '#991b1b',
      urgent: true,
    };
  }
  if (diff === 0) {
    return {
      label: `الشحن اليوم (${shipBy})`,
      bg: '#fee2e2',
      border: '#ef4444',
      color: '#991b1b',
      urgent: true,
    };
  }
  if (diff === 1) {
    return {
      label: `الشحن غداً (${shipBy})`,
      bg: '#fef3c7',
      border: '#d97706',
      color: '#92400e',
      urgent: true,
    };
  }
  return {
    label: `الشحن ${shipBy}`,
    bg: '#e2e8f0',
    border: '#94a3b8',
    color: '#1e293b',
    urgent: false,
  };
}

interface LastDecisionRecord {
  id: string;
  orderId: string;
  nameAr: string;
  prevStatus: OrderStatus;
  nextStatus: OrderStatus;
  prevNote: string;
  prevStore: string;
  newVersion: number;
}

interface MobileOpsDecisionPageProps {
  orders: AmazonOrder[];
  role: UserRole;
  onChangeRole: (role: UserRole) => void;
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
  onNavigate: (route: ActiveRoute) => void;
}

export const MobileOpsDecisionPage: React.FC<MobileOpsDecisionPageProps> = ({
  orders,
  role,
  onChangeRole,
  simState,
  onRetry,
  onDecideOrder,
  onUndoOrder,
  onNavigate,
}) => {
  const { token } = theme.useToken();
  const [cursor, setCursor] = useState(0);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [zoomImageOpen, setZoomImageOpen] = useState(false);
  const [lastDecision, setLastDecision] = useState<LastDecisionRecord | null>(null);

  const isDark = token.colorBgLayout === '#0b0f14';
  const mutedTextColor = isDark ? '#cbd5e1' : '#334155';
  const strongLabelColor = isDark ? '#f8fafc' : '#0f172a';
  const infoBoxBg = isDark ? '#1e293b' : '#f1f5f9';
  const infoBoxBorder = isDark ? '#334155' : '#cbd5e1';

  const queue = useMemo(() => {
    if (role === 'PURCHASE') {
      return orders.filter((o) => o.status === 'مطلوب شراء');
    }
    return orders.filter((o) => o.status === 'قيد المراجعة');
  }, [orders, role]);

  const safeIndex = queue.length > 0 ? Math.min(cursor, queue.length - 1) : 0;
  const current = queue[safeIndex] ?? null;

  const bottomTabs = useMemo(() => {
    if (role === 'PURCHASE') {
      return [
        { key: 'dashboard', label: 'الرئيسية', icon: <HomeOutlined />, route: 'dashboard' as ActiveRoute },
        { key: 'mobile-ops', label: 'المشتريات', icon: <ShoppingCartOutlined />, route: 'mobile-ops' as ActiveRoute },
        { key: 'custody', label: 'العهدة', icon: <WalletOutlined />, route: 'dashboard' as ActiveRoute },
        { key: 'task-calendar', label: 'المهام', icon: <CalendarOutlined />, route: 'task-calendar' as ActiveRoute },
      ];
    }
    return [
      { key: 'dashboard', label: 'الرئيسية', icon: <HomeOutlined />, route: 'dashboard' as ActiveRoute },
      { key: 'mobile-ops', label: 'قرار التشغيل', icon: <ThunderboltOutlined />, route: 'mobile-ops' as ActiveRoute },
      { key: 'task-calendar', label: 'المهام', icon: <CalendarOutlined />, route: 'task-calendar' as ActiveRoute },
      { key: 'warehouse', label: 'الطلبات', icon: <InboxOutlined />, route: 'amazon-orders' as ActiveRoute },
    ];
  }, [role]);

  const handleAction = async (nextStatus: OrderStatus) => {
    if (!current) return;
    const prevStatus = current.status;
    const prevNote = current.opsNotes;
    const prevStore = current.suggestedStore;
    const snap = { id: current.id, orderId: current.orderId, nameAr: current.nameAr };
    setCancelConfirmOpen(false);
    const updated = await onDecideOrder(current.id, nextStatus, current.opsNotes, current.suggestedStore);
    if (updated === null) return;
    setLastDecision({
      ...snap,
      prevStatus,
      nextStatus,
      prevNote,
      prevStore,
      newVersion: Number(updated?.version || Number(current.version || 1) + 1),
    });
    message.success(`تم تسجيل القرار: ${nextStatus}`);
    setCursor(0);
  };

  const handleUndo = async () => {
    if (!lastDecision) return;
    if (onUndoOrder) {
      await onUndoOrder(lastDecision.id, lastDecision.prevStatus, lastDecision.newVersion);
    } else {
      await onDecideOrder(
        lastDecision.id,
        lastDecision.prevStatus,
        lastDecision.prevNote,
        lastDecision.prevStore
      );
      message.info(`تم التراجع وإرجاع الطلب ${lastDecision.orderId} إلى «${lastDecision.prevStatus}»`);
    }
    setLastDecision(null);
    setCursor(0);
  };

  const handleSaveNote = () => {
    if (!current) return;
    onDecideOrder(current.id, current.status, noteDraft, current.suggestedStore);
    setNoteModalOpen(false);
    message.success('تم حفظ الملاحظة');
  };

  const shipBadge = current ? getShipByBadge(current.shipBy) : null;
  const currentImgSrc = current
    ? makeProductVisual(current.imageColor, current.asin, current.imageLabel)
    : '';

  return (
    <StateGuard
      simState={simState}
      onRetry={onRetry}
      emptyTitle="لا توجد طلبات بانتظار القرار"
      emptyDescription="تمت معالجة جميع الطلبات المعلقة في قائمة الموبايل."
    >
      <div className="mobile-preview-stage">
        {/* Desktop Role Switcher Helper */}
        <Card
          size="small"
          className="mobile-desktop-helper"
          style={{ width: '100%', maxWidth: 560 }}
          styles={{ body: { padding: '10px 14px' } }}
        >
          <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
            <div>
              <Text strong>معاينة الموبايل (390×844) — تبديل الدور</Text>
              <div style={{ fontSize: 12, color: mutedTextColor }}>
                تتغير الأزرار السفلية وقائمة العمل تلقائياً حسب الدور
              </div>
            </div>
            <Segmented
              value={role}
              onChange={(v) => {
                onChangeRole(v as UserRole);
                setCursor(0);
              }}
              options={[
                { label: 'فريق التشغيل', value: 'OPS' },
                { label: 'فريق المشتريات', value: 'PURCHASE' },
                { label: 'الإدارة', value: 'ADMIN' },
              ]}
            />
          </Space>
        </Card>

        {/* Independent Fixed-Frame Mobile Shell: Header + Scrollable Content + Docked Decision Bar + Bottom Nav */}
        <div
          className="mobile-device-shell mobile-device-shell-fixed"
          style={{ background: token.colorBgLayout }}
        >
          {/* 1. Fixed Mobile Header */}
          <div className="mobile-top-bar">
            <Space size={8}>
              <img
                src="/logo.png"
                alt="Totos Group"
                style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'contain' }}
              />
              <div style={{ fontWeight: 800, fontSize: 15, lineHeight: 1.2, color: '#ffffff' }}>
                {role === 'PURCHASE' ? 'قائمة فريق المشتريات' : 'قرار التشغيل السريع'}
              </div>
            </Space>
            <Badge
              count={queue.length}
              color="#f97316"
              showZero
              style={{ fontWeight: 800, fontSize: 12 }}
            />
          </div>

          {/* 2. Scrollable Middle Content ONLY */}
          <div className="mobile-body mobile-body-scroll">
            {/* Compact Undo Banner after ANY decision */}
            {lastDecision && (
              <div
                className="mobile-undo-banner"
                role="status"
                style={{
                  background: isDark ? '#291d12' : '#fff7ed',
                  border: '1.5px solid #f97316',
                  borderRadius: 10,
                  padding: '7px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 12.5, color: strongLabelColor }}>
                    تم التحويل إلى «{lastDecision.nextStatus}»
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: mutedTextColor,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {lastDecision.nameAr}
                  </div>
                </div>
                <Button
                  type="primary"
                  size="small"
                  icon={<RollbackOutlined />}
                  onClick={handleUndo}
                  style={{ flexShrink: 0, fontWeight: 800 }}
                >
                  تراجع
                </Button>
              </div>
            )}

            {/* Compact Queue Strip */}
            <div
              style={{
                background: token.colorBgContainer,
                border: `1px solid ${infoBoxBorder}`,
                borderRadius: 10,
                padding: '6px 10px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 4,
                }}
              >
                <Text strong style={{ fontSize: 12.5, color: strongLabelColor }}>
                  {queue.length > 0
                    ? `طلب ${safeIndex + 1} من ${queue.length} قيد المراجعة`
                    : 'القائمة مكتملة بالكامل'}
                </Text>
                <Space size={4}>
                  <Button
                    size="small"
                    aria-label="الطلب السابق"
                    icon={<RightOutlined />}
                    disabled={safeIndex <= 0}
                    onClick={() => setCursor((c) => Math.max(0, c - 1))}
                  />
                  <Button
                    size="small"
                    aria-label="الطلب التالي"
                    icon={<LeftOutlined />}
                    disabled={safeIndex >= queue.length - 1}
                    onClick={() => setCursor((c) => Math.min(queue.length - 1, c + 1))}
                  />
                </Space>
              </div>
              <Progress
                percent={
                  orders.length
                    ? Math.round(((orders.length - queue.length) / orders.length) * 100)
                    : 100
                }
                strokeColor="#f97316"
                showInfo={false}
                size="small"
              />
            </div>

            {current ? (
              <div
                style={{
                  background: token.colorBgContainer,
                  border: `1px solid ${infoBoxBorder}`,
                  borderRadius: 14,
                  padding: '10px 11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                {/* Compact Urgent Ship-By Banner (NO ASIN here) */}
                {shipBadge && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '5px 9px',
                      borderRadius: 8,
                      background: shipBadge.bg,
                      border: `1.5px solid ${shipBadge.border}`,
                      color: shipBadge.color,
                      fontWeight: 800,
                      fontSize: 12.5,
                    }}
                  >
                    {shipBadge.urgent ? <ExclamationCircleFilled /> : <ClockCircleFilled />}
                    <span className="tabular-nums">{shipBadge.label}</span>
                  </div>
                )}

                {/* Product Image (Tap to Zoom) + Name + BIG Qty + ASIN below Name */}
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <button
                    type="button"
                    className="mobile-img-zoom-btn"
                    aria-label="تكبير صورة المنتج"
                    onClick={() => setZoomImageOpen(true)}
                  >
                    <img
                      src={currentImgSrc}
                      alt={current.nameAr}
                      style={{
                        width: 78,
                        height: 78,
                        borderRadius: 12,
                        objectFit: 'cover',
                        display: 'block',
                      }}
                    />
                    <span className="mobile-img-zoom-chip">
                      <ZoomInOutlined />
                    </span>
                  </button>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <Title
                        level={5}
                        style={{
                          margin: 0,
                          fontSize: 14,
                          lineHeight: 1.35,
                          color: strongLabelColor,
                          flex: 1,
                        }}
                      >
                        {current.nameAr}
                      </Title>

                      <div
                        className="mobile-qty-pill tabular-nums"
                        aria-label={`الكمية ${current.qty}`}
                      >
                        <span className="mobile-qty-num">×{current.qty}</span>
                        <span className="mobile-qty-label">كمية</span>
                      </div>
                    </div>

                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: mutedTextColor,
                        marginTop: 2,
                        lineHeight: 1.3,
                      }}
                    >
                      {current.nameEn}
                    </div>

                    {/* ASIN moved cleanly under product name */}
                    <div style={{ marginTop: 4 }}>
                      <Tag
                        style={{
                          margin: 0,
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: strongLabelColor,
                          background: infoBoxBg,
                          borderColor: infoBoxBorder,
                        }}
                      >
                        ASIN: <LtrValue value={current.asin} mono strong copyable />
                      </Tag>
                    </div>
                  </div>
                </div>

                {/* Single Compact Row: Order ID + Warehouse Stock */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 6,
                    padding: '7px 10px',
                    borderRadius: 9,
                    background: infoBoxBg,
                    border: `1px solid ${infoBoxBorder}`,
                  }}
                >
                  <div style={{ fontSize: 12, color: mutedTextColor, fontWeight: 700 }}>
                    طلب:{' '}
                    <LtrValue
                      value={current.orderId}
                      mono
                      strong
                      copyable
                      style={{ color: strongLabelColor }}
                    />
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color:
                        current.warehouseStock >= current.qty
                          ? '#15803d'
                          : isDark
                          ? '#fbbf24'
                          : '#b45309',
                    }}
                  >
                    المخزن:{' '}
                    {current.warehouseStock > 0
                      ? `متاح ${current.warehouseStock}`
                      : 'غير متوفر'}
                  </div>
                </div>

                {/* Compact Separated Block 1: Suggested Store + Labeled Expected Price */}
                <div
                  style={{
                    padding: '7px 10px',
                    borderRadius: 9,
                    background: infoBoxBg,
                    border: `1px solid ${infoBoxBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <Space size={6} style={{ minWidth: 0 }}>
                    <ShopOutlined style={{ fontSize: 14, color: '#ea580c' }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: mutedTextColor }}>
                        المتجر المقترح
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 800, color: strongLabelColor }}>
                        {current.suggestedStore}
                      </div>
                    </div>
                  </Space>
                  <div
                    style={{
                      textAlign: 'left',
                      flexShrink: 0,
                      background: isDark ? '#291d12' : '#fff7ed',
                      border: '1px solid #fb923c',
                      borderRadius: 8,
                      padding: '3px 8px',
                    }}
                  >
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: mutedTextColor }}>
                      السعر المتوقع
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#c2410c' }}>
                      <LtrValue value={current.unitPriceEgp} strong /> ج.م
                    </div>
                  </div>
                </div>

                {/* Compact Separated Block 2: Customer / Ops Note */}
                <div
                  style={{
                    padding: '7px 10px',
                    borderRadius: 9,
                    background: infoBoxBg,
                    border: `1px solid ${infoBoxBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <Space size={6} align="start" style={{ flex: 1, minWidth: 0 }}>
                    <MessageOutlined
                      style={{ fontSize: 14, color: '#2563eb', marginTop: 2 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: mutedTextColor }}>
                        ملاحظة العميل / التشغيل
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: strongLabelColor }}>
                        {current.opsNotes || 'لا توجد ملاحظات مسجلة'}
                      </div>
                    </div>
                  </Space>
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setNoteDraft(current.opsNotes);
                      setNoteModalOpen(true);
                    }}
                  >
                    تعديل
                  </Button>
                </div>
              </div>
            ) : (
              <Alert
                type="success"
                showIcon
                message="ممتاز! لا توجد طلبات معلقة"
                description="اضغط «تراجع» أعلاه لاستعادة آخر قرار أو انتقل لشاشة أخرى."
              />
            )}
          </div>

          {/* 3. Fixed Docked Decision Buttons right above Bottom Nav */}
          {current && (
            <div
              className="mobile-decision-dock"
              style={{
                background: token.colorBgContainer,
                borderTop: `1.5px solid ${infoBoxBorder}`,
              }}
            >
              {role === 'PURCHASE' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <Button
                    type="primary"
                    block
                    className="mobile-primary-decision-btn"
                    icon={<CheckCircleFilled />}
                    style={{ background: '#16a34a', borderColor: '#16a34a' }}
                    onClick={() => handleAction('تم الشراء')}
                  >
                    تأكيد الشراء ({current.qty} قطعة)
                  </Button>
                </div>
              ) : (
                <>
                  {/* Primary 2 Decision Buttons */}
                  <div className="mobile-decision-pair">
                    <Button
                      type="primary"
                      block
                      className="mobile-primary-decision-btn"
                      icon={<ShoppingCartOutlined />}
                      onClick={() => handleAction('مطلوب شراء')}
                    >
                      مطلوب شراء
                    </Button>
                    <Button
                      block
                      className="mobile-primary-decision-btn"
                      icon={<CheckCircleFilled />}
                      style={{
                        background: '#16a34a',
                        borderColor: '#16a34a',
                        color: '#ffffff',
                      }}
                      onClick={() => handleAction('متوفر بالمخزن')}
                    >
                      متوفر بالمخزن
                    </Button>
                  </div>

                  {/* Visually separated, smaller Cancel button */}
                  <div className="mobile-cancel-row">
                    <Button
                      danger
                      type="text"
                      size="small"
                      className="mobile-cancel-btn"
                      icon={<CloseCircleOutlined />}
                      onClick={() => setCancelConfirmOpen(true)}
                    >
                      إلغاء الطلب
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 4. Fixed High-Contrast Mobile Bottom Navigation Bar */}
          <div
            className={`mobile-bottom-nav ${isDark ? 'mobile-bottom-nav-dark' : ''}`}
            style={{ background: token.colorBgContainer }}
          >
            {bottomTabs.map((tab) => {
              const isActive = tab.key === 'mobile-ops';
              return (
                <button
                  key={tab.key}
                  type="button"
                  className={`mobile-bottom-tab ${isActive ? 'active' : ''}`}
                  onClick={() => onNavigate(tab.route)}
                >
                  <span style={{ fontSize: 18 }}>{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Tap-to-Zoom Product Image Modal */}
      <Modal
        open={zoomImageOpen}
        onCancel={() => setZoomImageOpen(false)}
        footer={null}
        centered
        width={340}
        title={current ? current.nameAr : 'صورة المنتج'}
      >
        {current && (
          <Space direction="vertical" size={10} style={{ width: '100%', textAlign: 'center' }}>
            <img
              src={currentImgSrc}
              alt={current.nameAr}
              style={{
                width: '100%',
                maxWidth: 290,
                borderRadius: 16,
                objectFit: 'contain',
                margin: '0 auto',
                display: 'block',
              }}
            />
            <div style={{ fontWeight: 700, fontSize: 13, color: mutedTextColor }}>
              {current.nameEn}
            </div>
            <Tag color="orange" className="tabular-nums" style={{ fontSize: 13, fontWeight: 700 }}>
              ASIN: {current.asin} · الكمية: ×{current.qty}
            </Tag>
          </Space>
        )}
      </Modal>

      {/* Confirmation Modal Before Canceling Order */}
      <Modal
        open={cancelConfirmOpen}
        onCancel={() => setCancelConfirmOpen(false)}
        centered
        width={330}
        title={
          <Space>
            <ExclamationCircleFilled style={{ color: '#dc2626' }} />
            <span>تأكيد إلغاء الطلب</span>
          </Space>
        }
        footer={[
          <Button key="back" size="large" onClick={() => setCancelConfirmOpen(false)}>
            تراجع
          </Button>,
          <Button
            key="confirm"
            type="primary"
            danger
            size="large"
            onClick={() => handleAction('ملغي')}
          >
            نعم، إلغاء الطلب
          </Button>,
        ]}
      >
        {current && (
          <Space direction="vertical" size={6} style={{ width: '100%' }}>
            <Text strong>هل أنت متأكد من إلغاء هذا الطلب؟</Text>
            <Text>{current.nameAr}</Text>
            <Text code className="tabular-nums">
              {current.orderId}
            </Text>
          </Space>
        )}
      </Modal>

      {/* Quick Note Modal */}
      <Modal
        title="تعديل ملاحظة العميل / التشغيل"
        open={noteModalOpen}
        onOk={handleSaveNote}
        onCancel={() => setNoteModalOpen(false)}
        okText="حفظ"
        cancelText="إلغاء"
      >
        <Input.TextArea
          rows={3}
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          placeholder="اكتب ملاحظة لفريق المشتريات أو التشغيل..."
        />
      </Modal>
    </StateGuard>
  );
};
