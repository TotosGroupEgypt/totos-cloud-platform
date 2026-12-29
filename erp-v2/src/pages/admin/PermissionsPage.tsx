import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Checkbox,
  Col,
  Result,
  Row,
  Select,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import { ReloadOutlined, SaveOutlined, SettingOutlined } from '@ant-design/icons';
import { ErpRole, PermissionDef, UiSimState, UserRole } from '../../types/erp';
import { erpApi } from '../../services/api';
import { StateGuard } from '../../components/StateGuard';
import { LtrValue } from '../../components/LtrValue';
import { ASSIGNEE_OPTIONS } from '../../data/mockData';

const { Text, Title } = Typography;

interface PermissionsPageProps {
  role: UserRole;
  defaultAssignee: string;
  onChangeDefaultAssignee: (name: string) => void;
  simState: UiSimState;
  onRetry: () => void;
}

export const PermissionsPage: React.FC<PermissionsPageProps> = ({
  role,
  defaultAssignee,
  onChangeDefaultAssignee,
  simState,
  onRetry,
}) => {
  const [roles, setRoles] = useState<ErpRole[]>([]);
  const [catalog, setCatalog] = useState<PermissionDef[]>([]);
  const [selectedCode, setSelectedCode] = useState<string>('OPS');
  const [draftPerms, setDraftPerms] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await erpApi.listRoles();
      setRoles(res.roles);
      setCatalog(res.permissionCatalog);
      const current = res.roles.find((r) => r.code === selectedCode) ?? res.roles[0];
      if (current) {
        setSelectedCode(current.code);
        setDraftPerms(current.permissions);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تحميل مصفوفة الصلاحيات');
    } finally {
      setLoading(false);
    }
  }, [selectedCode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const groupedPerms = useMemo(() => {
    const map = new Map<string, PermissionDef[]>();
    for (const p of catalog) {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    }
    return [...map.entries()];
  }, [catalog]);

  const activeRoleObj = roles.find((r) => r.code === selectedCode) ?? null;

  const handleSaveRole = async () => {
    if (!activeRoleObj) return;
    setSaving(true);
    try {
      await erpApi.updateRole(activeRoleObj.code, { permissions: draftPerms });
      message.success(`تم حفظ صلاحيات «${activeRoleObj.name}» وتسجيل التعديل في سجل العمليات`);
      await loadData();
    } catch (err) {
      if (err instanceof Error) message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAssigneeSave = async (val: string) => {
    try {
      await erpApi.updateSettings({ defaultTaskAssignee: val });
      onChangeDefaultAssignee(val);
      message.success(`تم تحديث المسؤول الافتراضي للمهام إلى «${val}»`);
    } catch (err) {
      if (err instanceof Error) message.error(err.message);
    }
  };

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
            <Row align="middle" justify="space-between" gutter={[12, 12]}>
              <Col>
                <Title level={4} style={{ margin: 0 }}>
                  إدارة الصلاحيات والفرق
                </Title>
                <Text type="secondary" style={{ fontSize: 12.5 }}>
                  جميع الصلاحيات ({catalog.length} صلاحية) تُفحص على الخادم في كل طلب دون استثناء
                </Text>
              </Col>
              <Col>
                <Space wrap>
                  <SettingOutlined style={{ color: '#f97316' }} />
                  <Text strong>المسؤول الافتراضي للمهام:</Text>
                  <Select
                    style={{ width: 165 }}
                    value={defaultAssignee}
                    onChange={handleAssigneeSave}
                    options={ASSIGNEE_OPTIONS.map((a) => ({ label: a, value: a }))}
                  />
                </Space>
              </Col>
            </Row>
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={7}>
              <Card title="الفرق والأدوار">
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                  {roles.map((r) => {
                    const selected = r.code === selectedCode;
                    return (
                      <Card
                        key={r.code}
                        size="small"
                        hoverable
                        onClick={() => {
                          setSelectedCode(r.code);
                          setDraftPerms(r.permissions);
                        }}
                        style={{
                          borderColor: selected ? '#f97316' : undefined,
                          background: selected ? 'rgba(249, 115, 22, 0.08)' : undefined,
                        }}
                      >
                        <Row justify="space-between" align="middle">
                          <div>
                            <Text strong>{r.name}</Text>
                            <div style={{ fontSize: 12 }}>
                              <LtrValue value={r.code} mono />
                            </div>
                          </div>
                          <Tag color={selected ? 'orange' : 'default'}>
                            <LtrValue value={`${r.permissions.length}/${catalog.length}`} />
                          </Tag>
                        </Row>
                      </Card>
                    );
                  })}
                </Space>
              </Card>
            </Col>

            <Col xs={24} lg={17}>
              <Card
                title={
                  activeRoleObj
                    ? `صلاحيات فريق: ${activeRoleObj.name}`
                    : 'اختر فريقاً'
                }
                extra={
                  <Button
                    type="primary"
                    loading={saving}
                    icon={<SaveOutlined />}
                    onClick={handleSaveRole}
                  >
                    حفظ الصلاحيات
                  </Button>
                }
              >
                <Checkbox.Group
                  style={{ width: '100%' }}
                  value={draftPerms}
                  onChange={(vals) => setDraftPerms(vals.map(String))}
                >
                  <Row gutter={[14, 14]}>
                    {groupedPerms.map(([groupName, perms]) => (
                      <Col key={groupName} xs={24} md={12}>
                        <Card size="small" title={groupName}>
                          <Space direction="vertical" size={8} style={{ width: '100%' }}>
                            {perms.map((p) => (
                              <Checkbox key={p.key} value={p.key}>
                                {p.label}
                              </Checkbox>
                            ))}
                          </Space>
                        </Card>
                      </Col>
                    ))}
                  </Row>
                </Checkbox.Group>
              </Card>
            </Col>
          </Row>
        </Space>
      )}
    </StateGuard>
  );
};
