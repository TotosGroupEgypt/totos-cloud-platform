import React, { useMemo } from 'react';
import {
  Button,
  Card,
  Col,
  List,
  Progress,
  Row,
  Space,
  Statistic,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  MobileOutlined,
  ShoppingCartOutlined,
  SyncOutlined,
  TrophyOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import {
  ActiveRoute,
  ActivityEvent,
  AmazonOrder,
  TaskItem,
  TaskStatus,
  UiSimState,
  UserRole,
} from '../types/erp';
import { StateGuard } from '../components/StateGuard';
import { LtrValue } from '../components/LtrValue';
import { notifySuccessWithUndo } from '../utils/undoNotify';
import { formatArabicCount, renderArabicWithLtrIds } from '../utils/arabicText';

const { Title, Text } = Typography;

interface DashboardPageProps {
  role: UserRole;
  orders: AmazonOrder[];
  tasks: TaskItem[];
  activities: ActivityEvent[];
  defaultAssignee: string;
  simState: UiSimState;
  onRetry: () => void;
  onNavigate: (route: ActiveRoute) => void;
  onUpdateTaskStatus: (id: string, status: TaskStatus) => void;
}

const REFERENCE_TODAY = '2026-12-29';

function calcDaysLeft(dueDate: string): number {
  const a = new Date(`${dueDate}T00:00:00Z`).getTime();
  const b = new Date(`${REFERENCE_TODAY}T00:00:00Z`).getTime();
  return Math.round((a - b) / 86400000);
}

interface DailyPriorityItem {
  id: string;
  title: string;
  subtitle: string;
  refCode?: string;
  priorityRank: number;
  priorityLabel: 'عاجل' | 'متوسط' | 'عادي';
  priorityColor: string;
  done: boolean;
  isAutoLinked: boolean;
  actionLabel: string;
  onAction: () => void;
  onManualComplete?: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  role,
  orders,
  tasks,
  activities,
  defaultAssignee,
  simState,
  onRetry,
  onNavigate,
  onUpdateTaskStatus,
}) => {
  const pendingOrders = orders.filter((o) => o.status === 'قيد المراجعة');
  const toBuyOrders = orders.filter((o) => o.status === 'مطلوب شراء');
  const inStockOrders = orders.filter((o) => o.status === 'متوفر بالمخزن');
  const purchasedOrders = orders.filter(
    (o) => o.status === 'تم الشراء' || o.status === 'تم الاستلام بالمخزن'
  );
  const openTasks = tasks.filter((t) => t.status === 'Open' || t.status === 'In Progress');
  const overdueTasks = openTasks.filter((t) => calcDaysLeft(t.dueDate) < 0);
  const rejectedSyncCount = tasks.filter((t) => t.sheetSync === 'rejected').length;

  // Record-linked tasks auto-close when underlying records are completed; manual tasks get "تم"
  const dailyItems: DailyPriorityItem[] = useMemo(() => {
    const items: DailyPriorityItem[] = [];

    if (role === 'OPS' || role === 'ADMIN') {
      const done = pendingOrders.length === 0;
      items.push({
        id: 'daily-ops-orders',
        title: done
          ? 'تمت مراجعة جميع طلبات أمازون اليوم'
          : `مراجعة ${formatArabicCount(pendingOrders.length, 'طلب', 'طلبين', 'طلبات', 'طلباً')} بانتظار قرار التشغيل`,
        subtitle: 'تُغلق تلقائياً فور اتخاذ القرار على جميع الطلبات المعلقة',
        priorityRank: 1,
        priorityLabel: 'عاجل',
        priorityColor: 'red',
        done,
        isAutoLinked: true,
        actionLabel: 'فتح الطلبات',
        onAction: () => onNavigate('amazon-orders'),
      });
    }

    if (role === 'PURCHASE' || role === 'ADMIN') {
      const done = toBuyOrders.length === 0;
      items.push({
        id: 'daily-buy-list',
        title: done
          ? 'تم شراء جميع الأصناف المطلوبة'
          : `تأكيد شراء ${formatArabicCount(toBuyOrders.length, 'صنف', 'صنفين', 'أصناف', 'صنفاً')} لفريق المشتريات`,
        subtitle: 'تُغلق تلقائياً عند تأكيد الشراء من شاشة التشغيل/المشتريات',
        priorityRank: role === 'PURCHASE' ? 1 : 2,
        priorityLabel: role === 'PURCHASE' ? 'عاجل' : 'متوسط',
        priorityColor: role === 'PURCHASE' ? 'red' : 'orange',
        done,
        isAutoLinked: true,
        actionLabel: 'فتح التشغيل',
        onAction: () => onNavigate('mobile-ops'),
      });
    }

    // Manual & follow-up tasks from Task Calendar
    for (const t of tasks.slice(0, 4)) {
      const days = calcDaysLeft(t.dueDate);
      const isDone = t.status === 'Done' || t.status === 'Cancelled';
      const rank = days < 0 || t.priority === 'High' ? 1 : days === 0 ? 2 : 3;
      const isManualTask = t.type === 'general';
      items.push({
        id: `task-${t.id}`,
        title: t.title,
        subtitle:
          days < 0
            ? `متأخرة منذ ${formatArabicCount(Math.abs(days), 'يوم', 'يومين', 'أيام', 'يوماً')} · المسؤول: ${t.assignedTo}`
            : days === 0
            ? `موعدها اليوم · المسؤول: ${t.assignedTo}`
            : `الاستحقاق ${t.dueDate} · المسؤول: ${t.assignedTo}`,
        refCode: t.referenceId,
        priorityRank: rank,
        priorityLabel: rank === 1 ? 'عاجل' : rank === 2 ? 'متوسط' : 'عادي',
        priorityColor: rank === 1 ? 'red' : rank === 2 ? 'orange' : 'blue',
        done: isDone,
        isAutoLinked: !isManualTask,
        actionLabel: 'التقويم',
        onAction: () => onNavigate('task-calendar'),
        onManualComplete: isManualTask && !isDone
          ? () => {
              const prevStatus = t.status;
              onUpdateTaskStatus(t.id, 'Done');
              notifySuccessWithUndo('تم إغلاق المهمة اليدوية', t.title, () => {
                onUpdateTaskStatus(t.id, prevStatus);
              });
            }
          : undefined,
      });
    }

    return items.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return a.priorityRank - b.priorityRank;
    });
  }, [role, pendingOrders.length, toBuyOrders.length, tasks]);

  const totalDaily = dailyItems.length;
  const doneDaily = dailyItems.filter((i) => i.done).length;
  const dailyPercent = totalDaily > 0 ? Math.round((doneDaily / totalDaily) * 100) : 100;
  const allDailyDone = totalDaily > 0 && doneDaily === totalDaily;

  const decidedCount = orders.length - pendingOrders.length;
  const decidedRate = orders.length ? Math.round((decidedCount / orders.length) * 100) : 100;

  const roleHeading =
    role === 'PURCHASE'
      ? 'مهامك اليوم — فريق المشتريات'
      : role === 'ADMIN'
      ? 'مهامك اليوم — الإدارة العامة'
      : 'مهامك اليوم — فريق التشغيل';

  return (
    <StateGuard
      simState={simState}
      onRetry={onRetry}
      emptyTitle="لا توجد بيانات في الصفحة الرئيسية حالياً"
      emptyDescription="أضف طلبات أو مهام جديدة لتبدأ متابعة يومك."
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }} className="erp-panel-enter">
        {/* 1. Primary Hero: "مهامك اليوم" sorted by priority + Progress bar */}
        <Card
          style={{ borderRight: '4px solid #f97316' }}
          title={
            <Space wrap>
              <Title level={4} style={{ margin: 0 }}>
                {roleHeading}
              </Title>
              <Tag color={allDailyDone ? 'green' : 'orange'}>
                <LtrValue value={`${doneDaily}/${totalDaily}`} strong /> منجز
              </Tag>
            </Space>
          }
          extra={
            <Space wrap>
              <Button
                type="primary"
                icon={<ShoppingCartOutlined />}
                onClick={() => onNavigate('amazon-orders')}
              >
                طلبات أمازون ({pendingOrders.length})
              </Button>
              <Button icon={<MobileOutlined />} onClick={() => onNavigate('mobile-ops')}>
                قرارات التشغيل
              </Button>
            </Space>
          }
        >
          <Space direction="vertical" size={14} style={{ width: '100%' }}>
            <div>
              <Row justify="space-between" align="middle" style={{ marginBottom: 4 }}>
                <Text type="secondary">نسبة إنجاز مهام اليوم (توقيت القاهرة)</Text>
                <Text strong style={{ color: allDailyDone ? '#16a34a' : '#ea580c' }}>
                  <LtrValue value={`${dailyPercent}%`} strong />
                </Text>
              </Row>
              <Progress
                percent={dailyPercent}
                strokeColor={allDailyDone ? '#16a34a' : '#f97316'}
                showInfo={false}
              />
            </div>

            {allDailyDone ? (
              <div className="erp-all-done-card">
                <TrophyOutlined style={{ fontSize: 38, color: '#16a34a', marginBottom: 8 }} />
                <Title level={4} style={{ margin: '0 0 4px', color: '#15803d' }}>
                  أنجزت كل مهامك اليوم!
                </Title>
                <Text type="secondary" style={{ display: 'block' }}>
                  عمل رائع — جميع الطلبات والمهام ذات الأولوية مكتملة الآن.
                </Text>
              </div>
            ) : (
              <List
                size="small"
                dataSource={dailyItems.filter((i) => !i.done).slice(0, 5)}
                renderItem={(item) => (
                  <List.Item
                    actions={[
                      item.onManualComplete ? (
                        <Button
                          key="done"
                          type="primary"
                          size="small"
                          style={{ background: '#16a34a', borderColor: '#16a34a' }}
                          icon={<CheckCircleOutlined />}
                          onClick={item.onManualComplete}
                        >
                          تم
                        </Button>
                      ) : (
                        <Tag key="auto" style={{ margin: 0, fontSize: 11 }}>
                          إغلاق تلقائي
                        </Tag>
                      ),
                      <Button key="open" size="small" onClick={item.onAction}>
                        {item.actionLabel} <ArrowLeftOutlined />
                      </Button>,
                    ]}
                  >
                    <List.Item.Meta
                      avatar={
                        item.priorityRank === 1 ? (
                          <ExclamationCircleOutlined
                            style={{ fontSize: 18, color: '#dc2626', marginTop: 4 }}
                          />
                        ) : (
                          <ClockCircleOutlined
                            style={{ fontSize: 18, color: '#f97316', marginTop: 4 }}
                          />
                        )
                      }
                      title={
                        <Space wrap size={6}>
                          <Tag color={item.priorityColor} style={{ margin: 0 }}>
                            {item.priorityLabel}
                          </Tag>
                          <Text strong>{item.title}</Text>
                          {item.refCode && (
                            <Tag style={{ margin: 0 }}>
                              <LtrValue value={item.refCode} mono copyable />
                            </Tag>
                          )}
                        </Space>
                      }
                      description={
                        <Text type="secondary" style={{ fontSize: 12.5 }}>
                          {item.subtitle}
                        </Text>
                      }
                    />
                  </List.Item>
                )}
              />
            )}
          </Space>
        </Card>

        {/* 2. KPI Summary Row */}
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} xl={6}>
            <Card hoverable onClick={() => onNavigate('amazon-orders')}>
              <Statistic
                title="طلبات قيد المراجعة"
                value={pendingOrders.length}
                prefix={<ClockCircleOutlined style={{ color: '#d97706' }} />}
                valueStyle={{ color: '#d97706', fontWeight: 800 }}
                className="tabular-nums"
              />
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                من إجمالي <LtrValue value={orders.length} /> طلبات مسجلة
              </Text>
            </Card>
          </Col>

          <Col xs={24} sm={12} xl={6}>
            <Card hoverable onClick={() => onNavigate('amazon-orders')}>
              <Statistic
                title="مطلوب شراء (فريق المشتريات)"
                value={toBuyOrders.length}
                prefix={<ShoppingCartOutlined style={{ color: '#f97316' }} />}
                valueStyle={{ color: '#f97316', fontWeight: 800 }}
                className="tabular-nums"
              />
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                بالمخزن: <LtrValue value={inStockOrders.length} /> · تم الشراء:{' '}
                <LtrValue value={purchasedOrders.length} />
              </Text>
            </Card>
          </Col>

          <Col xs={24} sm={12} xl={6}>
            <Card>
              <Statistic
                title="رصيد العهدة النشطة"
                value={4850}
                suffix="ج.م"
                prefix={<WalletOutlined style={{ color: '#16a34a' }} />}
                valueStyle={{ color: '#16a34a', fontWeight: 800 }}
                className="tabular-nums"
              />
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                عهدة مفتوحة: <LtrValue value="CST-20261229-1" mono />
              </Text>
            </Card>
          </Col>

          <Col xs={24} sm={12} xl={6}>
            <Card hoverable onClick={() => onNavigate('task-calendar')}>
              <Statistic
                title="مهام مفتوحة في التقويم"
                value={openTasks.length}
                prefix={<CalendarOutlined style={{ color: '#2563eb' }} />}
                valueStyle={{ color: '#2563eb', fontWeight: 800 }}
                className="tabular-nums"
              />
              <Space size={6} style={{ marginTop: 2 }}>
                <Tag color={overdueTasks.length > 0 ? 'red' : 'green'} style={{ margin: 0 }}>
                  متأخرة: <LtrValue value={overdueTasks.length} />
                </Tag>
                {rejectedSyncCount > 0 && (
                  <Tag color="volcano" icon={<SyncOutlined />} style={{ margin: 0 }}>
                    مرفوضة بالشيت: <LtrValue value={rejectedSyncCount} />
                  </Tag>
                )}
              </Space>
            </Card>
          </Col>
        </Row>

        {/* 3. Progress Breakdown & Recent Activity with LTR Order IDs */}
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={11}>
            <Card
              title="ملخص قرارات التشغيل اليوم"
              extra={
                <Tag color="orange">
                  <LtrValue value={`${decidedRate}%`} strong /> تم البت فيها
                </Tag>
              }
            >
              <Space direction="vertical" size={14} style={{ width: '100%' }}>
                <div>
                  <Row justify="space-between">
                    <Text>الطلبات التي اتُّخذ عليها قرار</Text>
                    <LtrValue value={`${decidedCount}/${orders.length}`} strong />
                  </Row>
                  <Progress percent={decidedRate} strokeColor="#f97316" />
                </div>

                <div>
                  <Row justify="space-between">
                    <Text>متوفر بالمخزن</Text>
                    <LtrValue value={inStockOrders.length} />
                  </Row>
                  <Progress
                    percent={
                      orders.length ? Math.round((inStockOrders.length / orders.length) * 100) : 0
                    }
                    strokeColor="#16a34a"
                    showInfo={false}
                    size="small"
                  />
                </div>

                <div>
                  <Row justify="space-between">
                    <Text>مطلوب شراء / تم الشراء</Text>
                    <LtrValue value={toBuyOrders.length + purchasedOrders.length} />
                  </Row>
                  <Progress
                    percent={
                      orders.length
                        ? Math.round(
                            ((toBuyOrders.length + purchasedOrders.length) / orders.length) * 100
                          )
                        : 0
                    }
                    strokeColor="#2563eb"
                    showInfo={false}
                    size="small"
                  />
                </div>

                <Text type="secondary" style={{ fontSize: 12.5 }}>
                  المسؤول الافتراضي للمهام: <Text strong>{defaultAssignee}</Text>
                </Text>
              </Space>
            </Card>
          </Col>

          <Col xs={24} lg={13}>
            <Card
              title="آخر العمليات"
              extra={
                <Button type="link" onClick={() => onNavigate('task-calendar')}>
                  فتح تقويم المهام <ArrowLeftOutlined />
                </Button>
              }
            >
              <Timeline
                items={activities.slice(0, 5).map((a) => ({
                  dot:
                    a.tone === 'success' ? (
                      <CheckCircleFilled style={{ color: '#16a34a' }} />
                    ) : undefined,
                  color:
                    a.tone === 'success'
                      ? 'green'
                      : a.tone === 'danger'
                      ? 'red'
                      : a.tone === 'warning'
                      ? 'orange'
                      : 'blue',
                  children: (
                    <div>
                      <Space size={6} wrap>
                        <Text strong>{a.actor}</Text>
                        <Tag style={{ margin: 0, fontSize: 11 }}>{a.role}</Tag>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {a.time}
                        </Text>
                      </Space>
                      <div style={{ fontSize: 13, marginTop: 2 }}>
                        {renderArabicWithLtrIds(a.summary)}
                      </div>
                    </div>
                  ),
                }))}
              />
            </Card>
          </Col>
        </Row>
      </Space>
    </StateGuard>
  );
};
