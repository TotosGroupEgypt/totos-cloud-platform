import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Input, List, Modal, Space, Tag, Typography } from 'antd';
import type { InputRef } from 'antd';
import {
  CalendarOutlined,
  SearchOutlined,
  ShoppingCartOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { ActiveRoute, AmazonOrder, TaskItem } from '../types/erp';
import { LtrValue } from './LtrValue';

const { Text } = Typography;

export interface NavSearchEntry {
  key: string;
  label: string;
  group: string;
  ready: boolean;
  route?: ActiveRoute;
}

interface QuickSearchModalProps {
  open: boolean;
  onClose: () => void;
  navEntries: NavSearchEntry[];
  orders: AmazonOrder[];
  tasks: TaskItem[];
  onNavigate: (route: ActiveRoute) => void;
  onSelectOrder: (orderId: string) => void;
  onSelectTask: (taskId: string) => void;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  onClose,
  navEntries,
  orders,
  tasks,
  onNavigate,
  onSelectOrder,
  onSelectTask,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<InputRef>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();

    const matchedNav = navEntries
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q))
      .slice(0, 6)
      .map((n) => ({
        id: `nav-${n.key}`,
        kind: 'page' as const,
        title: n.label,
        subtitle: n.group,
        badge: n.ready ? 'متاح' : 'قريباً',
        badgeColor: n.ready ? 'orange' : 'default',
        disabled: !n.ready,
        onRun: () => {
          if (n.ready && n.route) {
            onNavigate(n.route);
            onClose();
          }
        },
      }));

    const matchedOrders = q
      ? orders
          .filter(
            (o) =>
              o.orderId.toLowerCase().includes(q) ||
              o.asin.toLowerCase().includes(q) ||
              o.nameAr.toLowerCase().includes(q) ||
              o.nameEn.toLowerCase().includes(q)
          )
          .slice(0, 4)
          .map((o) => ({
            id: `ord-${o.id}`,
            kind: 'order' as const,
            title: o.nameAr,
            subtitle: o.orderId,
            badge: o.status,
            badgeColor: 'blue',
            disabled: false,
            onRun: () => {
              onSelectOrder(o.id);
              onClose();
            },
          }))
      : [];

    const matchedTasks = q
      ? tasks
          .filter(
            (t) =>
              t.title.toLowerCase().includes(q) ||
              t.referenceId.toLowerCase().includes(q) ||
              t.assignedTo.toLowerCase().includes(q)
          )
          .slice(0, 4)
          .map((t) => ({
            id: `tsk-${t.id}`,
            kind: 'task' as const,
            title: t.title,
            subtitle: t.referenceId,
            badge: t.priority === 'High' ? 'عاجل' : t.priority === 'Medium' ? 'متوسط' : 'عادي',
            badgeColor: t.priority === 'High' ? 'red' : 'gold',
            disabled: false,
            onRun: () => {
              onSelectTask(t.id);
              onClose();
            },
          }))
      : [];

    return [...matchedNav, ...matchedOrders, ...matchedTasks];
  }, [query, navEntries, orders, tasks, onNavigate, onSelectOrder, onSelectTask, onClose]);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={560}
      centered
      closable={false}
      styles={{ body: { padding: 14 } }}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Input
          ref={inputRef}
          size="large"
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          prefix={<SearchOutlined style={{ color: '#f97316' }} />}
          placeholder="ابحث عن شاشة، رقم طلب، ASIN، أو مهمة..."
          suffix={
            <Tag style={{ margin: 0, fontSize: 11 }}>
              <LtrValue value="Esc" />
            </Tag>
          }
        />

        <List
          size="small"
          dataSource={results}
          locale={{ emptyText: 'لا توجد نتائج مطابقة للبحث' }}
          renderItem={(item) => (
            <List.Item
              onClick={item.onRun}
              style={{
                cursor: item.disabled ? 'not-allowed' : 'pointer',
                opacity: item.disabled ? 0.55 : 1,
                borderRadius: 8,
                padding: '8px 10px',
              }}
              className="quick-search-item"
              extra={<Tag color={item.badgeColor}>{item.badge}</Tag>}
            >
              <List.Item.Meta
                avatar={
                  item.kind === 'order' ? (
                    <ShoppingCartOutlined style={{ color: '#f97316', fontSize: 16 }} />
                  ) : item.kind === 'task' ? (
                    <CalendarOutlined style={{ color: '#2563eb', fontSize: 16 }} />
                  ) : (
                    <ThunderboltOutlined style={{ color: '#64748b', fontSize: 16 }} />
                  )
                }
                title={<Text strong>{item.title}</Text>}
                description={
                  item.kind === 'page' ? (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {item.subtitle}
                    </Text>
                  ) : (
                    <LtrValue value={item.subtitle} mono style={{ fontSize: 12 }} />
                  )
                }
              />
            </List.Item>
          )}
        />
      </Space>
    </Modal>
  );
};
