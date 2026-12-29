import React from 'react';
import { Button, Card, Empty, Result, Skeleton } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { UiSimState } from '../types/erp';

interface StateGuardProps {
  simState: UiSimState;
  onRetry: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  children: React.ReactNode;
}

export const StateGuard: React.FC<StateGuardProps> = ({
  simState,
  onRetry,
  emptyTitle = 'لا توجد بيانات مطابقة حالياً',
  emptyDescription = 'جرّب تغيير الفلاتر أو إضافة سجل جديد للبدء.',
  children,
}) => {
  if (simState === 'loading') {
    return (
      <Card>
        <Skeleton active paragraph={{ rows: 2 }} />
        <Skeleton active paragraph={{ rows: 4 }} style={{ marginTop: 20 }} />
        <Skeleton active paragraph={{ rows: 3 }} style={{ marginTop: 20 }} />
      </Card>
    );
  }

  if (simState === 'empty') {
    return (
      <Card>
        <Empty
          description={
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{emptyTitle}</div>
              <div style={{ opacity: 0.78 }}>{emptyDescription}</div>
            </div>
          }
        >
          <Button type="primary" onClick={onRetry}>
            إعادة عرض البيانات
          </Button>
        </Empty>
      </Card>
    );
  }

  if (simState === 'error') {
    return (
      <Card>
        <Result
          status="error"
          title="تعذّر تحميل البيانات حالياً"
          subTitle="تحقق من اتصالك بالإنترنت ثم أعد المحاولة."
          extra={[
            <Button
              key="retry"
              type="primary"
              icon={<ReloadOutlined />}
              onClick={onRetry}
            >
              إعادة المحاولة
            </Button>,
          ]}
        />
      </Card>
    );
  }

  return <>{children}</>;
};
