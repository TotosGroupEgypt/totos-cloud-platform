import React, { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Collapse,
  Divider,
  Form,
  Input,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  GoogleOutlined,
  LockOutlined,
  MailOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  IS_EMULATOR_ALLOWED,
  getApiBaseUrl,
  getAuthEmulatorUrl,
  loginWithEmail,
  loginWithGoogle,
  setApiBaseUrl,
  setAuthEmulatorUrl,
} from '../services/firebaseClient';

const { Title, Text } = Typography;

interface LoginPageProps {
  externalError?: string | null;
}

export const LoginPage: React.FC<LoginPageProps> = ({ externalError }) => {
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [apiUrlDraft, setApiUrlDraft] = useState(getApiBaseUrl());
  const [authUrlDraft, setAuthUrlDraft] = useState(getAuthEmulatorUrl());

  const handleEmailLogin = async (values: { email: string; password: string }) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await loginWithEmail(values.email, values.password);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
        setErrorMsg('البريد الإلكتروني أو كلمة المرور غير صحيحة');
      } else if (code.includes('network-request-failed')) {
        setErrorMsg('تعذّر الاتصال بخادم المصادقة — تأكد من تشغيل الخادم المحلي');
      } else {
        setErrorMsg('تعذّر تسجيل الدخول حالياً، حاول مرة أخرى');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await loginWithGoogle();
    } catch {
      setErrorMsg('تعذّر إتمام تسجيل الدخول بحساب Google');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickFill = (email: string) => {
    if (!IS_EMULATOR_ALLOWED) return;
    form.setFieldsValue({ email, password: 'Totos@2026!' });
  };

  const handleSaveLocalUrls = () => {
    setApiBaseUrl(apiUrlDraft);
    setAuthEmulatorUrl(authUrlDraft);
    message.success('تم حفظ عناوين الخادم المحلي — سيتم إعادة تحميل التطبيق');
    window.location.reload();
  };

  const shownError = errorMsg || externalError;

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'linear-gradient(145deg, #0f1419 0%, #1a2330 60%, #241911 100%)',
      }}
    >
      <Card
        style={{
          width: '100%',
          maxWidth: 420,
          borderRadius: 16,
          boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
        }}
        styles={{ body: { padding: '26px 24px' } }}
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <div style={{ textAlign: 'center' }}>
            <img
              src="/logo.png"
              alt="Totos Group"
              style={{
                width: 60,
                height: 60,
                objectFit: 'contain',
                borderRadius: 14,
                marginBottom: 8,
              }}
            />
            <Title level={4} style={{ margin: '0 0 4px' }}>
              تسجيل الدخول — Totos Group
            </Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              أدخل بيانات حسابك للوصول إلى لوحة إدارة العمليات
            </Text>
          </div>

          {shownError && (
            <Alert type="error" showIcon message={shownError} />
          )}

          <Form
            form={form}
            layout="vertical"
            onFinish={handleEmailLogin}
            requiredMark={false}
          >
            <Form.Item
              name="email"
              label="البريد الإلكتروني"
              rules={[
                { required: true, message: 'يرجى إدخال البريد الإلكتروني' },
                { type: 'email', message: 'صيغة البريد الإلكتروني غير صحيحة' },
              ]}
            >
              <Input
                size="large"
                dir="ltr"
                prefix={<MailOutlined />}
                placeholder="name@totosgroup.eg"
                autoComplete="username"
              />
            </Form.Item>

            <Form.Item
              name="password"
              label="كلمة المرور"
              rules={[{ required: true, message: 'يرجى إدخال كلمة المرور' }]}
            >
              <Input.Password
                size="large"
                dir="ltr"
                prefix={<LockOutlined />}
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </Form.Item>

            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={submitting}
              style={{ height: 46, fontWeight: 700 }}
            >
              تسجيل الدخول
            </Button>
          </Form>

          {!IS_EMULATOR_ALLOWED && (
            <>
              <Divider style={{ margin: '4px 0' }}>أو</Divider>
              <Button
                size="large"
                block
                icon={<GoogleOutlined />}
                loading={submitting}
                onClick={handleGoogleLogin}
              >
                المتابعة بحساب Google
              </Button>
            </>
          )}

          {/* Local Emulator-ONLY helpers — dead-code eliminated in production builds */}
          {IS_EMULATOR_ALLOWED && (
            <>
              <Divider style={{ margin: '4px 0' }}>
                <Tag color="orange" style={{ margin: 0 }}>
                  حسابات اختبار المحاكي المحلي فقط
                </Tag>
              </Divider>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Button
                  size="small"
                  icon={<UserOutlined />}
                  onClick={() => handleQuickFill('totos.group.egypt@gmail.com')}
                >
                  الإدارة (مؤسس)
                </Button>
                <Button
                  size="small"
                  icon={<UserOutlined />}
                  onClick={() => handleQuickFill('ops@totosgroup.eg')}
                >
                  فريق التشغيل
                </Button>
                <Button
                  size="small"
                  icon={<UserOutlined />}
                  onClick={() => handleQuickFill('purchase@totosgroup.eg')}
                >
                  فريق المشتريات
                </Button>
                <Button
                  size="small"
                  danger
                  icon={<UserOutlined />}
                  onClick={() => handleQuickFill('former.staff@totosgroup.eg')}
                >
                  حساب موقوف
                </Button>
              </div>

              <Collapse
                ghost
                size="small"
                items={[
                  {
                    key: 'net',
                    label: (
                      <Space size={6}>
                        <SettingOutlined />
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          إعداد عنوان الخادم المحلي (لتطبيق الأندرويد)
                        </Text>
                      </Space>
                    ),
                    children: (
                      <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        <Input
                          size="small"
                          dir="ltr"
                          value={apiUrlDraft}
                          onChange={(e) => setApiUrlDraft(e.target.value)}
                          placeholder="مثال: http://192.168.1.5:4173"
                          addonBefore="API"
                        />
                        <Input
                          size="small"
                          dir="ltr"
                          value={authUrlDraft}
                          onChange={(e) => setAuthUrlDraft(e.target.value)}
                          placeholder="مثال: http://192.168.1.5:9099"
                          addonBefore="Auth"
                        />
                        <Button size="small" type="primary" block onClick={handleSaveLocalUrls}>
                          حفظ وإعادة التحميل
                        </Button>
                      </Space>
                    ),
                  },
                ]}
              />
            </>
          )}
        </Space>
      </Card>
    </div>
  );
};
