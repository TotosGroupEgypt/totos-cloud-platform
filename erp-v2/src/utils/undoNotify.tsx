import React from 'react';
import { Button, notification } from 'antd';
import { CheckCircleFilled, RollbackOutlined } from '@ant-design/icons';

/**
 * Shows a clean, non-blocking success toast with an immediate Undo action button.
 */
export function notifySuccessWithUndo(
  title: string,
  description: string,
  onUndo: () => void
) {
  const key = `undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  notification.open({
    key,
    placement: 'bottomLeft',
    duration: 6,
    icon: <CheckCircleFilled style={{ color: '#16a34a' }} />,
    message: <span style={{ fontWeight: 700 }}>{title}</span>,
    description,
    btn: (
      <Button
        type="primary"
        size="small"
        icon={<RollbackOutlined />}
        onClick={() => {
          notification.destroy(key);
          onUndo();
        }}
      >
        تراجع
      </Button>
    ),
  });
}
