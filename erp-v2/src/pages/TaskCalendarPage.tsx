import React, { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Calendar,
  Card,
  DatePicker,
  Descriptions,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
  theme,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { Dayjs } from 'dayjs';
import {
  AppstoreOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DesktopOutlined,
  ExclamationCircleOutlined,
  HomeOutlined,
  MobileOutlined,
  PlusOutlined,
  SearchOutlined,
  SettingOutlined,
  SyncOutlined,
  TableOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  ActiveRoute,
  SheetSyncState,
  TaskItem,
  TaskPriority,
  TaskStatus,
  UiSimState,
} from '../types/erp';
import { ASSIGNEE_OPTIONS } from '../data/mockData';
import { StateGuard } from '../components/StateGuard';
import { LtrValue } from '../components/LtrValue';
import { notifySuccessWithUndo } from '../utils/undoNotify';

const { Text, Title } = Typography;

const REFERENCE_TODAY = '2026-12-29';

function calcDaysLeft(dueDate: string): number {
  const a = new Date(`${dueDate}T00:00:00Z`).getTime();
  const b = new Date(`${REFERENCE_TODAY}T00:00:00Z`).getTime();
  return Math.round((a - b) / 86400000);
}

const STATUS_LABEL: Record<TaskStatus, { label: string; color: string }> = {
  Open: { label: 'مفتوحة', color: 'orange' },
  'In Progress': { label: 'قيد التنفيذ', color: 'blue' },
  Done: { label: 'مكتملة', color: 'green' },
  Cancelled: { label: 'ملغاة', color: 'default' },
};

const PRIORITY_LABEL: Record<TaskPriority, { label: string; color: string }> = {
  High: { label: 'عاجل', color: 'red' },
  Medium: { label: 'متوسط', color: 'gold' },
  Low: { label: 'عادي', color: 'default' },
};

const SYNC_BADGE: Record<SheetSyncState, { label: string; color: string }> = {
  synced: { label: 'متزامن مع الشيت', color: 'green' },
  pending: { label: 'بانتظار المزامنة', color: 'blue' },
  rejected: { label: 'مرفوض بالتدقيق', color: 'volcano' },
};

interface TaskCalendarPageProps {
  tasks: TaskItem[];
  defaultAssignee: string;
  onChangeDefaultAssignee: (name: string) => void;
  simState: UiSimState;
  onRetry: () => void;
  onUpdateTaskStatus: (id: string, status: TaskStatus) => void;
  onCreateTask: (
    task: Omit<TaskItem, 'id' | 'sheetRecordId' | 'updatedAt' | 'updatedBy' | 'sheetSync'>
  ) => void;
  onNavigate: (route: ActiveRoute) => void;
  isNarrowViewport: boolean;
  initialSelectedTaskId?: string;
}

export const TaskCalendarPage: React.FC<TaskCalendarPageProps> = ({
  tasks,
  defaultAssignee,
  onChangeDefaultAssignee,
  simState,
  onRetry,
  onUpdateTaskStatus,
  onCreateTask,
  onNavigate,
  isNarrowViewport,
  initialSelectedTaskId,
}) => {
  const { token } = theme.useToken();
  const [surface, setSurface] = useState<'web' | 'mobile'>(isNarrowViewport ? 'mobile' : 'web');
  const [webView, setWebView] = useState<'table' | 'kanban' | 'calendar'>('table');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedTaskId, setSelectedTaskId] = useState<string>(
    initialSelectedTaskId || tasks[0]?.id || ''
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [form] = Form.useForm();

  const sortedFilteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = tasks.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.referenceId.toLowerCase().includes(q) ||
        t.assignedTo.toLowerCase().includes(q) ||
        t.note.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const aClosed = a.status === 'Done' || a.status === 'Cancelled';
      const bClosed = b.status === 'Done' || b.status === 'Cancelled';
      if (aClosed !== bClosed) return aClosed ? 1 : -1;
      const dA = calcDaysLeft(a.dueDate);
      const dB = calcDaysLeft(b.dueDate);
      return aClosed ? dB - dA : dA - dB;
    });
  }, [tasks, search, statusFilter]);

  const selectedTask =
    sortedFilteredTasks.find((t) => t.id === selectedTaskId) ??
    tasks.find((t) => t.id === selectedTaskId) ??
    sortedFilteredTasks[0] ??
    null;

  const updateWithUndo = (task: TaskItem, nextStatus: TaskStatus) => {
    const prevStatus = task.status;
    onUpdateTaskStatus(task.id, nextStatus);
    notifySuccessWithUndo(
      `تم تحديث حالة المهمة إلى «${STATUS_LABEL[nextStatus].label}»`,
      task.title,
      () => onUpdateTaskStatus(task.id, prevStatus)
    );
  };

  const renderDaysLeft = (task: TaskItem) => {
    if (task.status === 'Done') return <Tag color="green">مكتملة</Tag>;
    if (task.status === 'Cancelled') return <Tag>ملغاة</Tag>;
    const days = calcDaysLeft(task.dueDate);
    if (days < 0) {
      return (
        <Tag color="red">
          متأخرة (<LtrValue value={days} strong />)
        </Tag>
      );
    }
    if (days === 0) {
      return (
        <Tag color="orange">
          اليوم (<LtrValue value={0} strong />)
        </Tag>
      );
    }
    return (
      <Tag color="blue">
        <LtrValue value={`+${days}`} strong /> يوم
      </Tag>
    );
  };

  const columns: ColumnsType<TaskItem> = [
    {
      title: 'المهمة والمرجع',
      key: 'title',
      width: 265,
      render: (_, rec) => (
        <div>
          <Text strong style={{ display: 'block' }}>
            {rec.title}
          </Text>
          <Space size={6} style={{ marginTop: 3 }} wrap>
            <LtrValue value={rec.referenceId} mono copyable style={{ fontSize: 11.5 }} />
            <Tag
              color={SYNC_BADGE[rec.sheetSync].color}
              icon={<SyncOutlined />}
              style={{ fontSize: 11, margin: 0 }}
            >
              {SYNC_BADGE[rec.sheetSync].label}
            </Tag>
          </Space>
        </div>
      ),
    },
    {
      title: 'الأولوية',
      dataIndex: 'priority',
      key: 'priority',
      width: 82,
      render: (p: TaskPriority) => (
        <Tag color={PRIORITY_LABEL[p].color} style={{ margin: 0 }}>
          {PRIORITY_LABEL[p].label}
        </Tag>
      ),
    },
    {
      title: 'الاستحقاق',
      dataIndex: 'dueDate',
      key: 'dueDate',
      width: 106,
      sorter: (a, b) => a.dueDate.localeCompare(b.dueDate),
      render: (d: string) => <LtrValue value={d} />,
    },
    {
      title: 'الأيام المتبقية',
      key: 'daysLeft',
      width: 115,
      render: (_, rec) => renderDaysLeft(rec),
    },
    {
      title: 'المسؤول',
      dataIndex: 'assignedTo',
      key: 'assignedTo',
      width: 100,
    },
    {
      title: 'الحالة',
      dataIndex: 'status',
      key: 'status',
      width: 96,
      render: (s: TaskStatus) => (
        <Tag color={STATUS_LABEL[s].color} className="erp-status-pop" style={{ margin: 0 }}>
          {STATUS_LABEL[s].label}
        </Tag>
      ),
    },
  ];

  const handleSubmitNewTask = async () => {
    const vals = await form.validateFields();
    onCreateTask({
      title: vals.title,
      type: vals.type,
      referenceId: vals.referenceId || 'MAN-2026',
      dueDate: (vals.dueDate as Dayjs).format('YYYY-MM-DD'),
      status: 'Open',
      assignedTo: vals.assignedTo || defaultAssignee,
      priority: vals.priority,
      note: vals.note || '',
    });
    form.resetFields();
    setCreateOpen(false);
    message.success('تم إنشاء المهمة بنجاح');
  };

  const renderMobileTaskView = () => {
    const overdue = sortedFilteredTasks.filter(
      (t) => t.status !== 'Done' && t.status !== 'Cancelled' && calcDaysLeft(t.dueDate) < 0
    );
    const active = sortedFilteredTasks.filter(
      (t) => t.status !== 'Done' && t.status !== 'Cancelled' && calcDaysLeft(t.dueDate) >= 0
    );
    const closed = sortedFilteredTasks.filter(
      (t) => t.status === 'Done' || t.status === 'Cancelled'
    );

    const renderGroup = (heading: string, list: TaskItem[], accent: string) =>
      list.length > 0 && (
        <div key={heading}>
          <Text strong style={{ color: accent, fontSize: 13, display: 'block', marginBottom: 6 }}>
            {heading} (<LtrValue value={list.length} />)
          </Text>
          <Space direction="vertical" size={8} style={{ width: '100%' }}>
            {list.map((task) => (
              <Card key={task.id} size="small" style={{ borderRadius: 12 }}>
                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                  <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
                    {renderDaysLeft(task)}
                    <Tag color={PRIORITY_LABEL[task.priority].color}>
                      {PRIORITY_LABEL[task.priority].label}
                    </Tag>
                  </Space>
                  <Text strong style={{ fontSize: 13.5 }}>
                    {task.title}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    <LtrValue value={task.referenceId} mono /> · {task.assignedTo} ·{' '}
                    <LtrValue value={task.dueDate} />
                  </Text>
                  {task.sheetSync === 'rejected' && task.sheetRejectionReason && (
                    <Alert
                      type="error"
                      showIcon
                      message="تم رفض تعديل الشيت"
                      description={task.sheetRejectionReason}
                    />
                  )}
                  {task.status !== 'Done' && task.status !== 'Cancelled' && (
                    <Space style={{ width: '100%' }}>
                      <Button
                        type="primary"
                        block
                        style={{ height: 42, background: '#16a34a', borderColor: '#16a34a' }}
                        icon={<CheckCircleOutlined />}
                        onClick={() => updateWithUndo(task, 'Done')}
                      >
                        إتمام المهمة
                      </Button>
                      {task.status === 'Open' && (
                        <Button
                          block
                          style={{ height: 42 }}
                          onClick={() => updateWithUndo(task, 'In Progress')}
                        >
                          بدء التنفيذ
                        </Button>
                      )}
                    </Space>
                  )}
                </Space>
              </Card>
            ))}
          </Space>
        </div>
      );

    return (
      <div className="mobile-preview-stage">
        <div className="mobile-device-shell" style={{ background: token.colorBgLayout }}>
          <div className="mobile-top-bar">
            <Space size={8}>
              <CalendarOutlined style={{ fontSize: 18, color: '#fb923c' }} />
              <div style={{ fontWeight: 800, fontSize: 15 }}>Task Calendar</div>
            </Space>
            <Button
              type="primary"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => setCreateOpen(true)}
            >
              مهمة
            </Button>
          </div>

          <div className="mobile-body">
            <Input
              allowClear
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في المهام أو المرجع..."
              prefix={<SearchOutlined />}
            />
            {renderGroup('مهام متأخرة', overdue, '#dc2626')}
            {renderGroup('مهام اليوم والقادمة', active, '#2563eb')}
            {renderGroup('مكتملة وملغاة', closed, '#16a34a')}
          </div>

          <div
            className="mobile-bottom-nav"
            style={{ background: token.colorBgContainer }}
          >
            <button
              type="button"
              className="mobile-bottom-tab"
              onClick={() => onNavigate('dashboard')}
            >
              <HomeOutlined style={{ fontSize: 18 }} />
              <span>الرئيسية</span>
            </button>
            <button
              type="button"
              className="mobile-bottom-tab"
              onClick={() => onNavigate('mobile-ops')}
            >
              <ThunderboltOutlined style={{ fontSize: 18 }} />
              <span>التشغيل</span>
            </button>
            <button type="button" className="mobile-bottom-tab active">
              <CalendarOutlined style={{ fontSize: 18 }} />
              <span>المهام</span>
            </button>
            <button
              type="button"
              className="mobile-bottom-tab"
              onClick={() => setSettingsOpen(true)}
            >
              <SettingOutlined style={{ fontSize: 18 }} />
              <span>الإعدادات</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <StateGuard
      simState={simState}
      onRetry={onRetry}
      emptyTitle="لا توجد مهام في التقويم"
      emptyDescription="أضف مهمة جديدة أو جرّب تغيير الفلاتر."
    >
      <Space direction="vertical" size={14} style={{ width: '100%' }} className="erp-panel-enter">
        <Card styles={{ body: { padding: '14px 18px' } }}>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
              <div>
                <Title level={4} style={{ margin: 0 }}>
                  Task Calendar — تقويم المهام والمتابعة
                </Title>
                <Text type="secondary" style={{ fontSize: 12.5 }}>
                  متابعة المرتجعات وSafe-T والمهام التشغيلية مع مزامنة ثنائية ومراجعة تلقائية مع الشيت
                </Text>
              </div>

              <Space wrap>
                <Segmented
                  value={surface}
                  onChange={(v) => setSurface(v as 'web' | 'mobile')}
                  options={[
                    { label: 'عرض الويب', value: 'web', icon: <DesktopOutlined /> },
                    { label: 'عرض الموبايل', value: 'mobile', icon: <MobileOutlined /> },
                  ]}
                />
                <Button icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>
                  المسؤول الافتراضي: {defaultAssignee}
                </Button>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => setCreateOpen(true)}
                >
                  مهمة جديدة
                </Button>
              </Space>
            </Space>

            {surface === 'web' && (
              <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
                <Space wrap>
                  <Segmented
                    value={webView}
                    onChange={(v) => setWebView(v as 'table' | 'kanban' | 'calendar')}
                    options={[
                      { label: 'جدول وتفاصيل', value: 'table', icon: <TableOutlined /> },
                      { label: 'لوحة المهام', value: 'kanban', icon: <AppstoreOutlined /> },
                      { label: 'التقويم', value: 'calendar', icon: <CalendarOutlined /> },
                    ]}
                  />
                  <Select
                    value={statusFilter}
                    onChange={setStatusFilter}
                    style={{ width: 150 }}
                    options={[
                      { label: 'كل الحالات', value: 'ALL' },
                      { label: 'مفتوحة', value: 'Open' },
                      { label: 'قيد التنفيذ', value: 'In Progress' },
                      { label: 'مكتملة', value: 'Done' },
                      { label: 'ملغاة', value: 'Cancelled' },
                    ]}
                  />
                </Space>

                <Input
                  allowClear
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث بالعنوان، المرجع، أو المسؤول..."
                  prefix={<SearchOutlined />}
                  style={{ width: 280, maxWidth: '100%' }}
                />
              </Space>
            )}
          </Space>
        </Card>

        {surface === 'mobile' ? (
          renderMobileTaskView()
        ) : webView === 'table' ? (
          <div className="master-detail-grid">
            <Card styles={{ body: { padding: 0 } }}>
              <Table<TaskItem>
                rowKey="id"
                columns={columns}
                dataSource={sortedFilteredTasks}
                size="middle"
                scroll={{ x: 640 }}
                pagination={{ pageSize: 10, showSizeChanger: true }}
                rowClassName={(rec) => (selectedTask?.id === rec.id ? 'erp-row-selected' : '')}
                onRow={(rec) => ({
                  onClick: () => setSelectedTaskId(rec.id),
                  style: { cursor: 'pointer' },
                })}
              />
            </Card>

            <div className="master-detail-pane">
              {selectedTask && (
                <Card
                  key={selectedTask.id}
                  className="detail-dock-card erp-panel-enter"
                  title={
                    <Space>
                      <Text strong>تفاصيل المهمة</Text>
                      <Tag color={STATUS_LABEL[selectedTask.status].color}>
                        {STATUS_LABEL[selectedTask.status].label}
                      </Tag>
                    </Space>
                  }
                >
                  <div className="detail-dock-scroll">
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                      <Title level={5} style={{ margin: 0 }}>
                        {selectedTask.title}
                      </Title>

                      {selectedTask.sheetSync === 'rejected' &&
                        selectedTask.sheetRejectionReason && (
                          <Alert
                            type="error"
                            showIcon
                            message="تم رفض تعديل الشيت"
                            description={selectedTask.sheetRejectionReason}
                          />
                        )}

                      <Descriptions column={1} size="small" bordered>
                        <Descriptions.Item label="المرجع">
                          <LtrValue value={selectedTask.referenceId} mono strong copyable />
                        </Descriptions.Item>
                        <Descriptions.Item label="معرّف الصف">
                          <LtrValue value={selectedTask.sheetRecordId} mono />
                        </Descriptions.Item>
                        <Descriptions.Item label="تاريخ الاستحقاق">
                          <LtrValue value={selectedTask.dueDate} />
                        </Descriptions.Item>
                        <Descriptions.Item label="الأيام المتبقية">
                          {renderDaysLeft(selectedTask)}
                        </Descriptions.Item>
                        <Descriptions.Item label="المسؤول">
                          {selectedTask.assignedTo}
                        </Descriptions.Item>
                        <Descriptions.Item label="حالة المزامنة">
                          <Tag color={SYNC_BADGE[selectedTask.sheetSync].color}>
                            {SYNC_BADGE[selectedTask.sheetSync].label}
                          </Tag>
                        </Descriptions.Item>
                        <Descriptions.Item label="الملاحظة">
                          {selectedTask.note || '—'}
                        </Descriptions.Item>
                      </Descriptions>
                    </Space>
                  </div>

                  <div className="detail-dock-footer">
                    <Space wrap style={{ width: '100%' }}>
                      <Button
                        type="primary"
                        style={{ background: '#16a34a', borderColor: '#16a34a' }}
                        icon={<CheckCircleOutlined />}
                        disabled={selectedTask.status === 'Done'}
                        onClick={() => updateWithUndo(selectedTask, 'Done')}
                      >
                        تعيين كمكتملة
                      </Button>
                      <Button
                        icon={<ClockCircleOutlined />}
                        disabled={selectedTask.status === 'In Progress'}
                        onClick={() => updateWithUndo(selectedTask, 'In Progress')}
                      >
                        قيد التنفيذ
                      </Button>
                      <Button
                        danger
                        icon={<ExclamationCircleOutlined />}
                        disabled={selectedTask.status === 'Cancelled'}
                        onClick={() => updateWithUndo(selectedTask, 'Cancelled')}
                      >
                        إلغاء
                      </Button>
                    </Space>
                  </div>
                </Card>
              )}
            </div>
          </div>
        ) : webView === 'kanban' ? (
          <div className="kanban-grid">
            {(['Open', 'In Progress', 'Done', 'Cancelled'] as TaskStatus[]).map((colStatus) => {
              const colItems = sortedFilteredTasks.filter((t) => t.status === colStatus);
              return (
                <div
                  key={colStatus}
                  className="kanban-col"
                  style={{ background: token.colorBgContainer }}
                >
                  <Space
                    style={{ width: '100%', justifyContent: 'space-between', marginBottom: 12 }}
                  >
                    <Tag color={STATUS_LABEL[colStatus].color} style={{ fontWeight: 700 }}>
                      {STATUS_LABEL[colStatus].label}
                    </Tag>
                    <Badge count={colItems.length} showZero color="#64748b" />
                  </Space>

                  <Space direction="vertical" size={10} style={{ width: '100%' }}>
                    {colItems.map((task) => (
                      <Card
                        key={task.id}
                        size="small"
                        hoverable
                        onClick={() => {
                          setSelectedTaskId(task.id);
                          setWebView('table');
                        }}
                      >
                        <Space direction="vertical" size={6} style={{ width: '100%' }}>
                          <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                            {renderDaysLeft(task)}
                            <Tag color={PRIORITY_LABEL[task.priority].color} style={{ margin: 0 }}>
                              {PRIORITY_LABEL[task.priority].label}
                            </Tag>
                          </Space>
                          <Text strong style={{ fontSize: 13 }}>
                            {task.title}
                          </Text>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            {task.assignedTo} · <LtrValue value={task.dueDate} />
                          </Text>
                        </Space>
                      </Card>
                    ))}
                  </Space>
                </div>
              );
            })}
          </div>
        ) : (
          <Card>
            <Calendar
              defaultValue={dayjs(REFERENCE_TODAY)}
              cellRender={(value) => {
                const dateStr = value.format('YYYY-MM-DD');
                const dayTasks = tasks.filter((t) => t.dueDate === dateStr);
                if (!dayTasks.length) return null;
                return (
                  <Space direction="vertical" size={2} style={{ width: '100%' }}>
                    {dayTasks.map((t) => (
                      <Badge
                        key={t.id}
                        status={
                          t.status === 'Done'
                            ? 'success'
                            : calcDaysLeft(t.dueDate) < 0
                            ? 'error'
                            : 'processing'
                        }
                        text={<span style={{ fontSize: 11 }}>{t.title.slice(0, 24)}</span>}
                      />
                    ))}
                  </Space>
                );
              }}
            />
          </Card>
        )}
      </Space>

      {/* Create Task Modal */}
      <Modal
        title="إنشاء مهمة جديدة"
        open={createOpen}
        onOk={handleSubmitNewTask}
        onCancel={() => setCreateOpen(false)}
        okText="إنشاء"
        cancelText="إلغاء"
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            type: 'general',
            priority: 'Medium',
            assignedTo: defaultAssignee,
            dueDate: dayjs(REFERENCE_TODAY).add(2, 'day'),
          }}
        >
          <Form.Item
            name="title"
            label="عنوان المهمة"
            rules={[{ required: true, message: 'يرجى إدخال عنوان المهمة' }]}
          >
            <Input placeholder="مثال: متابعة شحنة مرتجعة أو مطالبة Safe-T" />
          </Form.Item>
          <Form.Item name="type" label="النوع">
            <Select
              options={[
                { label: '↩️ متابعة مرتجع (دورة 21 يوم)', value: 'return_followup' },
                { label: '🛡️ متابعة مطالبة Safe-T', value: 'safet_followup' },
                { label: 'مهمة تشغيلية عامة', value: 'general' },
              ]}
            />
          </Form.Item>
          <Form.Item name="referenceId" label="المرجع">
            <Input placeholder="405-XXXXXXX-XXXXXXX" />
          </Form.Item>
          <Form.Item name="dueDate" label="تاريخ الاستحقاق" rules={[{ required: true }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="assignedTo" label="المسؤول">
            <Select options={ASSIGNEE_OPTIONS.map((a) => ({ label: a, value: a }))} />
          </Form.Item>
          <Form.Item name="priority" label="الأولوية">
            <Select
              options={[
                { label: 'عاجل', value: 'High' },
                { label: 'متوسط', value: 'Medium' },
                { label: 'عادي', value: 'Low' },
              ]}
            />
          </Form.Item>
          <Form.Item name="note" label="ملاحظة">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Configurable Default Task Assignee Modal */}
      <Modal
        title="إعداد المسؤول الافتراضي للمهام"
        open={settingsOpen}
        onOk={() => setSettingsOpen(false)}
        onCancel={() => setSettingsOpen(false)}
        okText="حفظ الإعداد"
        cancelText="إغلاق"
      >
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Text type="secondary">
            يُعيَّن هذا الموظف تلقائياً عند إنشاء مهام متابعة المرتجعات أو مطالبات Safe-T.
          </Text>
          <Select
            style={{ width: '100%' }}
            value={defaultAssignee}
            onChange={(val) => {
              onChangeDefaultAssignee(val);
              message.success(`تم تحديث المسؤول الافتراضي إلى «${val}»`);
            }}
            options={ASSIGNEE_OPTIONS.map((a) => ({ label: a, value: a }))}
          />
        </Space>
      </Modal>
    </StateGuard>
  );
};
