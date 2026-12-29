import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Drawer,
  Form,
  Input,
  Modal,
  Result,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import { ErpRole, ErpUser, PermissionDef, UiSimState, UserRole } from '../../types/erp';
import { erpApi } from '../../services/api';
import { StateGuard } from '../../components/StateGuard';
import { LtrValue } from '../../components/LtrValue';
import { notifySuccessWithUndo } from '../../utils/undoNotify';

const { Text, Title } = Typography;

interface UsersPageProps {
  role: UserRole;
  simState: UiSimState;
  onRetry: () => void;
}

export const UsersPage: React.FC<UsersPageProps> = ({ role, simState, onRetry }) => {
  const [users, setUsers] = useState<ErpUser[]>([]);
  const [roles, setRoles] = useState<ErpRole[]>([]);
  const [permCatalog, setPermCatalog] = useState<PermissionDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm] = Form.useForm();
  const [saving, setSaving] = useState(false);

  const [editingUser, setEditingUser] = useState<ErpUser | null>(null);
  const [editForm] = Form.useForm();
  const [useCustomPerms, setUseCustomPerms] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [uRes, rRes] = await Promise.all([
        erpApi.listUsers(),
        erpApi.listRoles(),
      ]);
      setUsers(uRes.users);
      setRoles(rRes.roles);
      setPermCatalog(rRes.permissionCatalog);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المستخدمين');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.teamName.toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter]);

  const openEdit = (user: ErpUser) => {
    setEditingUser(user);
    const hasCustom = Array.isArray(user.customPermissions);
    setUseCustomPerms(hasCustom);
    editForm.setFieldsValue({
      name: user.name,
      teamCode: user.teamCode,
      status: user.status,
      phone: user.phone,
      notes: user.notes,
      customPermissions: hasCustom ? user.customPermissions : user.effectivePermissions,
    });
  };

  const handleCreate = async () => {
    try {
      const vals = await createForm.validateFields();
      setSaving(true);
      await erpApi.createUser({
        email: vals.email,
        name: vals.name,
        teamCode: vals.teamCode,
        status: vals.status,
        phone: vals.phone,
        notes: vals.notes,
      });
      createForm.resetFields();
      setCreateOpen(false);
      message.success('تم إنشاء المستخدم وتسجيل العملية في سجل التدقيق');
      await loadData();
    } catch (err) {
      if (err instanceof Error) message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingUser) return;
    try {
      const vals = await editForm.validateFields();
      setSaving(true);
      const prev = {
        name: editingUser.name,
        teamCode: editingUser.teamCode,
        status: editingUser.status,
        phone: editingUser.phone,
        notes: editingUser.notes,
        customPermissions: editingUser.customPermissions,
      };
      await erpApi.updateUser(editingUser.id, {
        name: vals.name,
        teamCode: vals.teamCode,
        status: vals.status,
        phone: vals.phone,
        notes: vals.notes,
        customPermissions: useCustomPerms ? vals.customPermissions || [] : null,
      });
      const targetId = editingUser.id;
      const targetName = vals.name;
      setEditingUser(null);
      await loadData();
      notifySuccessWithUndo(
        'تم تحديث بيانات المستخدم',
        `${targetName} — تم حفظ التغيير في سجل العمليات`,
        async () => {
          try {
            await erpApi.updateUser(targetId, prev);
            await loadData();
          } catch (e) {
            if (e instanceof Error) message.error(e.message);
          }
        }
      );
    } catch (err) {
      if (err instanceof Error) message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnsType<ErpUser> = [
    {
      title: 'المستخدم',
      key: 'name',
      render: (_, rec) => (
        <div>
          <Text strong style={{ display: 'block' }}>
            {rec.name}
          </Text>
          <LtrValue value={rec.email} mono copyable style={{ fontSize: 12 }} />
        </div>
      ),
    },
    {
      title: 'الفريق',
      dataIndex: 'teamName',
      key: 'teamName',
      width: 150,
      render: (name: string, rec) => (
        <Tag color={rec.teamCode === 'ADMIN' ? 'orange' : 'blue'}>{name}</Tag>
      ),
    },
    {
      title: 'الصلاحيات الفعالة',
      key: 'perms',
      width: 145,
      render: (_, rec) => (
        <Space size={4}>
          <Tag>
            <LtrValue value={`${rec.effectivePermissions.length}/${permCatalog.length || 26}`} />
          </Tag>
          {Array.isArray(rec.customPermissions) && <Tag color="purple">مخصصة</Tag>}
        </Space>
      ),
    },
    {
      title: 'الحالة',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (s: 'نشط' | 'موقوف') => (
        <Tag color={s === 'نشط' ? 'green' : 'red'}>{s}</Tag>
      ),
    },
    {
      title: 'آخر دخول',
      dataIndex: 'lastLogin',
      key: 'lastLogin',
      width: 145,
      render: (v: string) => <LtrValue value={v} />,
    },
    {
      title: 'إجراء',
      key: 'act',
      width: 90,
      render: (_, rec) => (
        <Button size="small" onClick={() => openEdit(rec)}>
          تعديل
        </Button>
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
                  إدارة المستخدمين
                </Title>
                <Text type="secondary" style={{ fontSize: 12.5 }}>
                  إضافة الحسابات وتحديد الفرق وحالة النشاط مع فحص الصلاحيات على الخادم وتسجيل كل تعديل
                </Text>
              </div>
              <Space wrap>
                <Input
                  allowClear
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث بالاسم أو البريد..."
                  prefix={<SearchOutlined />}
                  style={{ width: 240 }}
                />
                <Select
                  value={statusFilter}
                  onChange={setStatusFilter}
                  style={{ width: 120 }}
                  options={[
                    { label: 'كل الحالات', value: 'ALL' },
                    { label: 'نشط', value: 'نشط' },
                    { label: 'موقوف', value: 'موقوف' },
                  ]}
                />
                <Button
                  type="primary"
                  icon={<UserAddOutlined />}
                  onClick={() => setCreateOpen(true)}
                >
                  مستخدم جديد
                </Button>
              </Space>
            </Space>
          </Card>

          <Card styles={{ body: { padding: 0 } }}>
            <Table<ErpUser>
              rowKey="id"
              columns={columns}
              dataSource={filteredUsers}
              size="middle"
              pagination={{ pageSize: 10 }}
              onRow={(rec) => ({
                onClick: () => openEdit(rec),
                style: { cursor: 'pointer' },
              })}
            />
          </Card>
        </Space>
      )}

      {/* Create User Modal */}
      <Modal
        title="إضافة مستخدم جديد"
        open={createOpen}
        onOk={handleCreate}
        confirmLoading={saving}
        onCancel={() => setCreateOpen(false)}
        okText="إنشاء المستخدم"
        cancelText="إلغاء"
      >
        <Form
          form={createForm}
          layout="vertical"
          initialValues={{ teamCode: 'OPS', status: 'نشط' }}
        >
          <Form.Item
            name="name"
            label="الاسم الكامل"
            rules={[{ required: true, message: 'يرجى إدخال اسم المستخدم' }]}
          >
            <Input placeholder="مثال: خالد إبراهيم" />
          </Form.Item>
          <Form.Item
            name="email"
            label="البريد الإلكتروني"
            rules={[
              { required: true, message: 'يرجى إدخال البريد الإلكتروني' },
              { type: 'email', message: 'صيغة البريد غير صحيحة' },
            ]}
          >
            <Input dir="ltr" placeholder="name@totosgroup.eg" />
          </Form.Item>
          <Form.Item name="teamCode" label="الفريق" rules={[{ required: true }]}>
            <Select options={roles.map((r) => ({ label: r.name, value: r.code }))} />
          </Form.Item>
          <Form.Item name="status" label="الحالة">
            <Select
              options={[
                { label: 'نشط', value: 'نشط' },
                { label: 'موقوف', value: 'موقوف' },
              ]}
            />
          </Form.Item>
          <Form.Item name="phone" label="رقم الهاتف">
            <Input dir="ltr" placeholder="010XXXXXXXX" />
          </Form.Item>
          <Form.Item name="notes" label="ملاحظات">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Edit User Drawer with Fixed Footer */}
      <Drawer
        placement="left"
        width={450}
        open={editingUser !== null}
        onClose={() => setEditingUser(null)}
        title={editingUser ? `تعديل المستخدم: ${editingUser.name}` : 'تعديل المستخدم'}
        footer={
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={() => setEditingUser(null)}>إلغاء</Button>
            <Button type="primary" loading={saving} icon={<PlusOutlined />} onClick={handleSaveEdit}>
              حفظ التعديلات
            </Button>
          </Space>
        }
      >
        {editingUser && (
          <Form form={editForm} layout="vertical">
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 14 }}
              message={<LtrValue value={editingUser.email} mono copyable />}
            />
            <Form.Item name="name" label="الاسم" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="teamCode" label="الفريق" rules={[{ required: true }]}>
              <Select options={roles.map((r) => ({ label: r.name, value: r.code }))} />
            </Form.Item>
            <Form.Item name="status" label="حالة الحساب">
              <Select
                options={[
                  { label: 'نشط', value: 'نشط' },
                  { label: 'موقوف (يمنع الدخول فوراً)', value: 'موقوف' },
                ]}
              />
            </Form.Item>
            <Form.Item name="phone" label="رقم الهاتف">
              <Input dir="ltr" />
            </Form.Item>
            <Form.Item name="notes" label="ملاحظات">
              <Input.TextArea rows={2} />
            </Form.Item>

            <div style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between' }}>
              <Text strong>تخصيص صلاحيات فردية لهذا المستخدم</Text>
              <Switch checked={useCustomPerms} onChange={setUseCustomPerms} />
            </div>

            {useCustomPerms && (
              <Form.Item name="customPermissions">
                <Checkbox.Group style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {permCatalog.map((p) => (
                    <Checkbox key={p.key} value={p.key}>
                      {p.label} <Text type="secondary">({p.group})</Text>
                    </Checkbox>
                  ))}
                </Checkbox.Group>
              </Form.Item>
            )}
          </Form>
        )}
      </Drawer>
    </StateGuard>
  );
};
