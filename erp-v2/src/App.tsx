import React, { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  ConfigProvider,
  Drawer,
  Grid,
  Layout,
  Menu,
  Segmented,
  Space,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import type { MenuProps } from 'antd';
import arEG from 'antd/locale/ar_EG';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LogoutOutlined,
  AppstoreOutlined,
  AuditOutlined,
  BarcodeOutlined,
  BulbFilled,
  BulbOutlined,
  CalendarOutlined,
  CarOutlined,
  CheckSquareOutlined,
  ControlOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  HomeOutlined,
  InboxOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  MobileOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  ShoppingCartOutlined,
  StarFilled,
  StarOutlined,
  SyncOutlined,
  TeamOutlined,
  TruckOutlined,
  UserOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import {
  ActiveRoute,
  ActivityEvent,
  AmazonOrder,
  ErpUser,
  OrderStatus,
  ReviewQueueItem,
  TaskItem,
  TaskStatus,
  UiSimState,
  UserRole,
} from './types/erp';
import {
  INITIAL_ACTIVITIES,
  INITIAL_ORDERS,
  INITIAL_TASKS,
} from './data/mockData';
import { buildErpTheme } from './theme/themeConfig';
import { DashboardPage } from './pages/DashboardPage';
import { AmazonOrdersWebPage } from './pages/AmazonOrdersWebPage';
import { MobileOpsDecisionPage } from './pages/MobileOpsDecisionPage';
import { PurchasingPage } from './pages/PurchasingPage';
import { CustodyPage } from './pages/CustodyPage';
import { TaskCalendarPage } from './pages/TaskCalendarPage';
import { UsersPage } from './pages/admin/UsersPage';
import { PermissionsPage } from './pages/admin/PermissionsPage';
import { AuditLogPage } from './pages/admin/AuditLogPage';
import { LoginPage } from './pages/LoginPage';
import { clientAuth, logoutUser } from './services/firebaseClient';
import { erpApi } from './services/api';
import { LtrValue } from './components/LtrValue';
import { NavSearchEntry, QuickSearchModal } from './components/QuickSearchModal';

const { Header, Sider, Content } = Layout;
const { Text } = Typography;
const { useBreakpoint } = Grid;

const ROUTE_TITLES: Record<ActiveRoute, string> = {
  dashboard: 'الرئيسية',
  'amazon-orders': 'طلبات أمازون',
  'mobile-ops': 'قرارات التشغيل',
  'amazon-purchasing': 'المشتريات',
  'amazon-custody': 'العهدة',
  'task-calendar': 'Task Calendar',
  'admin-users': 'المستخدمون',
  'admin-roles': 'الصلاحيات',
  'admin-audit': 'سجل العمليات',
};

const ROUTE_TO_GROUP: Record<ActiveRoute, string> = {
  dashboard: 'workspace',
  'amazon-orders': 'amazon',
  'mobile-ops': 'amazon',
  'amazon-purchasing': 'amazon',
  'amazon-custody': 'amazon',
  'task-calendar': 'tracking',
  'admin-users': 'admin',
  'admin-roles': 'admin',
  'admin-audit': 'admin',
};

interface NavLeafSpec {
  key: string;
  label: string;
  icon: React.ReactNode;
  route?: ActiveRoute;
  ready: boolean;
  roles: UserRole[];
  badge?: number;
}

interface NavGroupSpec {
  key: string;
  label: string;
  icon: React.ReactNode;
  roles: UserRole[];
  ready?: boolean;
  children?: NavLeafSpec[];
}

export const App: React.FC = () => {
  const screens = useBreakpoint();
  const isMobile = screens.md === false;

  const [darkMode, setDarkMode] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeRoute, setActiveRoute] = useState<ActiveRoute>('dashboard');
  const [activeMenuKey, setActiveMenuKey] = useState<string>('dashboard');
  // Only the active page's group is open by default (accordion behavior)
  const [openGroups, setOpenGroups] = useState<string[]>(['workspace']);
  const [favorites, setFavorites] = useState<ActiveRoute[]>([
    'dashboard',
    'amazon-orders',
    'admin-users',
  ]);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);

  const [role, setRole] = useState<UserRole>('OPS');
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<ErpUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [simState, setSimState] = useState<UiSimState>('ready');
  const [selectedOrderId, setSelectedOrderId] = useState<string | undefined>(undefined);
  const [selectedTaskId, setSelectedTaskId] = useState<string | undefined>(undefined);

  const [orders, setOrders] = useState<AmazonOrder[]>([]);
  const [reviewQueue, setReviewQueue] = useState<ReviewQueueItem[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [tasks, setTasks] = useState<TaskItem[]>(INITIAL_TASKS);
  const [activities, setActivities] = useState<ActivityEvent[]>(INITIAL_ACTIVITIES);
  const [defaultAssignee, setDefaultAssignee] = useState<string>('محمد علي');

  useEffect(() => {
    document.documentElement.dir = 'rtl';
    document.documentElement.lang = 'ar';
  }, []);

  const refreshOrders = async () => {
    setOrdersLoading(true);
    try {
      const [ordRes, revRes] = await Promise.all([
        erpApi.listOrders(),
        erpApi.listReviewQueue().catch(() => ({ items: [], total: 0 })),
      ]);
      setOrders(ordRes.orders);
      setReviewQueue(revRes.items);
    } catch {
      setOrders([]);
      setReviewQueue([]);
    } finally {
      setOrdersLoading(false);
    }
  };

  // Real Firebase Auth session listener -> verifies profile & live status via /api/me
  useEffect(() => {
    const unsub = onAuthStateChanged(clientAuth, async (fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        setOrders([]);
        setReviewQueue([]);
        setAuthChecked(true);
        return;
      }
      setAuthError(null);
      try {
        const me = await erpApi.getMe();
        setCurrentUser(me.user);
        const derivedRole: UserRole = me.user.effectivePermissions.includes('admin')
          ? 'ADMIN'
          : me.user.teamCode === 'PURCHASE'
          ? 'PURCHASE'
          : 'OPS';
        setRole(derivedRole);
        if (me.settings?.defaultTaskAssignee) {
          setDefaultAssignee(me.settings.defaultTaskAssignee);
        }
        if (
          me.user.effectivePermissions.includes('admin') ||
          me.user.effectivePermissions.includes('div_amazon_store')
        ) {
          await refreshOrders();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذّر التحقق من صلاحية الحساب';
        setAuthError(msg);
        setCurrentUser(null);
        await logoutUser();
      } finally {
        setAuthChecked(true);
      }
    });
    return () => unsub();
  }, []);

  // Global Ctrl+K / Cmd+K Quick Search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pendingOrdersCount = orders.filter((o) => o.status === 'قيد المراجعة').length;
  const openTasksCount = tasks.filter(
    (t) => t.status === 'Open' || t.status === 'In Progress'
  ).length;

  const handleIngestSampleOrders = async () => {
    try {
      const res = await erpApi.ingestSampleOrders();
      setOrders(res.orders);
      setReviewQueue(res.reviewQueue || []);
      message.success(
        `تم فحص ${res.emailsScanned} إيميلات: إضافة ${res.created}، مكرر ${res.duplicatesSkipped}، يحتاج مراجعة ${res.needsReviewCount}`
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'تعذّر سحب نماذج الإيميلات');
    }
  };

  const handleResolveReviewItem = async (id: string) => {
    try {
      await erpApi.resolveReviewQueueItem(id);
      setReviewQueue((prev) => prev.filter((r) => r.id !== id));
      message.success('تم تأكيد المراجعة وإغلاق التنبيه');
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'تعذّر إغلاق عنصر المراجعة');
    }
  };

  const handleDecideOrder = async (
    id: string,
    status: OrderStatus,
    note?: string,
    store?: string
  ): Promise<AmazonOrder | null> => {
    const target = orders.find((o) => o.id === id);
    if (!target) return null;
    try {
      const res = await erpApi.decideOrder(id, {
        decision: status,
        expectedVersion: Number(target.version || 1),
        opsNotes: note,
        suggestedStore: store,
        opId: `op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      });
      setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
      setActivities((prev) => [
        {
          id: `ACT-${Date.now()}`,
          time: 'الآن',
          actor: currentUser?.name || 'المستخدم',
          role: currentUser?.teamName || 'فريق التشغيل',
          division: 'متجر أمازون',
          summary: `تحديث الطلب ${target.orderId} إلى «${status}»`,
          tone:
            status === 'متوفر بالمخزن' || status === 'تم الشراء'
              ? 'success'
              : status === 'ملغي'
              ? 'danger'
              : 'warning',
        },
        ...prev.slice(0, 6),
      ]);
      return res.order;
    } catch (err) {
      message.warning(err instanceof Error ? err.message : 'تعذّر حفظ القرار');
      await refreshOrders();
      return null;
    }
  };

  const handleUndoOrder = async (
    id: string,
    targetStatus: OrderStatus,
    expectedVersion: number
  ): Promise<AmazonOrder | null> => {
    try {
      const res = await erpApi.undoOrderDecision(id, {
        targetStatus,
        expectedVersion,
        opId: `undo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      });
      setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
      message.info(`تم التراجع وإرجاع الطلب إلى «${targetStatus}» وتسجيل التراجع في سجل العمليات`);
      return res.order;
    } catch (err) {
      message.warning(err instanceof Error ? err.message : 'تعذّر التراجع عن القرار');
      await refreshOrders();
      return null;
    }
  };

  const handleBulkDecide = async (ids: string[], status: OrderStatus) => {
    const items = ids
      .map((id) => orders.find((o) => o.id === id))
      .filter((o): o is AmazonOrder => Boolean(o))
      .map((o) => ({
        id: o.id,
        expectedVersion: Number(o.version || 1),
        opId: `bulk_${Date.now()}_${o.id}_${Math.random().toString(36).slice(2, 6)}`,
      }));
    if (items.length === 0) return;

    try {
      const res = await erpApi.bulkDecideOrders({ decision: status, items });
      const updatedMap = new Map(res.updated.map((u) => [u.id, u]));
      setOrders((prev) => prev.map((o) => updatedMap.get(o.id) ?? o));
      if (res.conflicts.length > 0) {
        message.warning(
          `تم تحديث ${res.updated.length} طلبات، وتعذّر تحديث ${res.conflicts.length} بسبب تضارب قرار سابق`
        );
        await refreshOrders();
      }
      if (res.updated.length > 0) {
        setActivities((prev) => [
          {
            id: `ACT-${Date.now()}`,
            time: 'الآن',
            actor: currentUser?.name || 'المستخدم',
            role: currentUser?.teamName || 'فريق التشغيل',
            division: 'متجر أمازون',
            summary: `تحديث جماعي لعدد ${res.updated.length} طلبات إلى «${status}»`,
            tone: status === 'ملغي' ? 'danger' : 'success',
          },
          ...prev.slice(0, 6),
        ]);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'تعذّر تنفيذ القرار الجماعي');
      await refreshOrders();
    }
  };

  const handleUpdateTaskStatus = (id: string, status: TaskStatus) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              status,
              updatedAt: '2026-12-29 الآن',
              sheetSync: 'pending',
            }
          : t
      )
    );
  };

  const handleCreateTask = (
    newTask: Omit<TaskItem, 'id' | 'sheetRecordId' | 'updatedAt' | 'updatedBy' | 'sheetSync'>
  ) => {
    const created: TaskItem = {
      ...newTask,
      id: `TSK-${Math.floor(200 + Math.random() * 799)}`,
      sheetRecordId: `rec_tsk_${Date.now().toString(36)}`,
      updatedAt: '2026-12-29 الآن',
      updatedBy: 'المستخدم الحالي',
      sheetSync: 'pending',
    };
    setTasks((prev) => [created, ...prev]);
  };

  const navigate = (route: ActiveRoute, menuKey?: string) => {
    setActiveRoute(route);
    setActiveMenuKey(menuKey ?? route);
    // Keep only the active page's group open
    const targetGroup = menuKey === 'my-tasks' ? 'workspace' : ROUTE_TO_GROUP[route];
    setOpenGroups([targetGroup]);
    setDrawerOpen(false);
  };

  const toggleFavorite = (e: React.MouseEvent, route: ActiveRoute) => {
    e.stopPropagation();
    setFavorites((prev) =>
      prev.includes(route) ? prev.filter((r) => r !== route) : [...prev, route]
    );
  };

  // Full 8-group ERP Navigation Architecture filtered by user role
  const navGroups: NavGroupSpec[] = useMemo(
    () => [
      {
        key: 'workspace',
        label: 'مساحة العمل',
        icon: <AppstoreOutlined />,
        roles: ['ADMIN', 'OPS', 'PURCHASE'],
        children: [
          {
            key: 'dashboard',
            label: 'الرئيسية',
            icon: <DashboardOutlined />,
            route: 'dashboard',
            ready: true,
            roles: ['ADMIN', 'OPS', 'PURCHASE'],
          },
          {
            key: 'my-tasks',
            label: 'مهامي',
            icon: <CheckSquareOutlined />,
            route: 'task-calendar',
            ready: true,
            roles: ['ADMIN', 'OPS', 'PURCHASE'],
            badge: openTasksCount,
          },
        ],
      },
      {
        key: 'amazon',
        label: 'متجر أمازون',
        icon: <ShoppingCartOutlined />,
        roles: ['ADMIN', 'OPS', 'PURCHASE'],
        children: [
          {
            key: 'amazon-orders',
            label: 'الطلبات',
            icon: <ShoppingCartOutlined />,
            route: 'amazon-orders',
            ready: true,
            roles: ['ADMIN', 'OPS', 'PURCHASE'],
            badge: pendingOrdersCount,
          },
          {
            key: 'mobile-ops',
            label: 'قرارات التشغيل',
            icon: <MobileOutlined />,
            route: 'mobile-ops',
            ready: true,
            roles: ['ADMIN', 'OPS', 'PURCHASE'],
          },
          {
            key: 'amazon-purchasing',
            label: 'المشتريات',
            icon: <ShoppingCartOutlined />,
            route: 'amazon-purchasing',
            ready: true,
            roles: ['ADMIN', 'PURCHASE'],
            badge: orders.filter((o) => o.status === 'مطلوب شراء').length,
          },
          {
            key: 'amazon-custody',
            label: 'العهدة',
            icon: <WalletOutlined />,
            route: 'amazon-custody',
            ready: true,
            roles: ['ADMIN', 'PURCHASE'],
          },
          {
            key: 'amazon-receiving',
            label: 'الاستلام',
            icon: <InboxOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
        ],
      },
      {
        key: 'warehouse',
        label: 'المخزن',
        icon: <DatabaseOutlined />,
        roles: ['ADMIN', 'OPS'],
        children: [
          {
            key: 'wh-products',
            label: 'المنتجات',
            icon: <AppstoreOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
          {
            key: 'wh-movements',
            label: 'حركات المخزون',
            icon: <SyncOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
          {
            key: 'wh-barcodes',
            label: 'الباركود والرفوف',
            icon: <BarcodeOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
        ],
      },
      {
        key: 'tracking',
        label: 'المتابعة',
        icon: <CalendarOutlined />,
        roles: ['ADMIN', 'OPS', 'PURCHASE'],
        children: [
          {
            key: 'task-calendar',
            label: 'Task Calendar',
            icon: <CalendarOutlined />,
            route: 'task-calendar',
            ready: true,
            roles: ['ADMIN', 'OPS', 'PURCHASE'],
            badge: openTasksCount,
          },
          {
            key: 'trk-pickup',
            label: 'PickUp',
            icon: <TruckOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
          {
            key: 'trk-returns',
            label: 'المرتجعات',
            icon: <RollbackOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
          {
            key: 'trk-safet',
            label: 'Safe-T',
            icon: <SafetyCertificateOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
          {
            key: 'trk-deductions',
            label: 'الخصومات',
            icon: <AuditOutlined />,
            ready: false,
            roles: ['ADMIN', 'OPS'],
          },
        ],
      },
      {
        key: 'hr',
        label: 'الموارد البشرية',
        icon: <TeamOutlined />,
        roles: ['ADMIN'],
        ready: false,
      },
      {
        key: 'fleet',
        label: 'الأسطول',
        icon: <CarOutlined />,
        roles: ['ADMIN'],
        ready: false,
      },
      {
        key: 'property-lodge',
        label: 'العقارات والضيافة',
        icon: <HomeOutlined />,
        roles: ['ADMIN'],
        ready: false,
      },
      {
        key: 'admin',
        label: 'الإدارة',
        icon: <SettingOutlined />,
        roles: ['ADMIN'],
        children: [
          {
            key: 'admin-users',
            label: 'المستخدمون',
            icon: <UserOutlined />,
            route: 'admin-users',
            ready: true,
            roles: ['ADMIN'],
          },
          {
            key: 'admin-roles',
            label: 'الصلاحيات',
            icon: <ControlOutlined />,
            route: 'admin-roles',
            ready: true,
            roles: ['ADMIN'],
          },
          {
            key: 'admin-audit',
            label: 'سجل العمليات',
            icon: <AuditOutlined />,
            route: 'admin-audit',
            ready: true,
            roles: ['ADMIN'],
          },
          {
            key: 'adm-sheets',
            label: 'مزامنة الشيتات',
            icon: <SyncOutlined />,
            ready: false,
            roles: ['ADMIN'],
          },
        ],
      },
    ],
    [pendingOrdersCount, openTasksCount]
  );

  const visibleGroups = useMemo(() => {
    return navGroups
      .filter((g) => g.roles.includes(role))
      .map((g) => ({
        ...g,
        children: g.children?.filter((c) => c.roles.includes(role)),
      }))
      .filter((g) => !g.children || g.children.length > 0);
  }, [navGroups, role]);

  const searchEntries: NavSearchEntry[] = useMemo(() => {
    const out: NavSearchEntry[] = [];
    for (const g of visibleGroups) {
      if (g.children && g.children.length > 0) {
        for (const c of g.children) {
          out.push({
            key: c.key,
            label: c.label,
            group: g.label,
            ready: c.ready,
            route: c.route,
          });
        }
      } else {
        out.push({
          key: g.key,
          label: g.label,
          group: 'الأقسام',
          ready: Boolean(g.ready),
        });
      }
    }
    return out;
  }, [visibleGroups]);

  // Expanded menu items (accordion groups)
  const expandedMenuItems: MenuProps['items'] = useMemo(() => {
    return visibleGroups.map((g) => {
      if (!g.children) {
        return {
          key: g.key,
          icon: g.icon,
          label: (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span>{g.label}</span>
              <Tag
                style={{
                  margin: 0,
                  fontSize: 10,
                  lineHeight: '16px',
                  padding: '0 5px',
                  background: 'rgba(148,163,184,0.16)',
                  borderColor: 'transparent',
                  color: '#94a3b8',
                }}
              >
                قريباً
              </Tag>
            </div>
          ),
        };
      }

      return {
        key: g.key,
        icon: g.icon,
        label: g.label,
        children: g.children.map((c) => {
          const isFav = c.route ? favorites.includes(c.route) : false;
          return {
            key: c.key,
            icon: c.icon,
            label: (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.label}</span>
                <Space size={4}>
                  {c.ready && c.badge !== undefined && c.badge > 0 && (
                    <Badge count={c.badge} size="small" color="#f97316" />
                  )}
                  {c.ready && c.route && (
                    <button
                      type="button"
                      className={`erp-fav-star-btn ${isFav ? 'is-fav' : ''}`}
                      aria-label={isFav ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                      onClick={(e) => toggleFavorite(e, c.route!)}
                    >
                      {isFav ? <StarFilled /> : <StarOutlined />}
                    </button>
                  )}
                  {!c.ready && (
                    <Tag
                      style={{
                        margin: 0,
                        fontSize: 10,
                        lineHeight: '16px',
                        padding: '0 5px',
                        background: 'rgba(148,163,184,0.16)',
                        borderColor: 'transparent',
                        color: '#94a3b8',
                      }}
                    >
                      قريباً
                    </Tag>
                  )}
                </Space>
              </div>
            ),
          };
        }),
      };
    });
  }, [visibleGroups, favorites]);

  // Collapsed menu items: flat unique icon per ready page + Tooltip (NO duplicate stars!)
  const collapsedMenuItems: MenuProps['items'] = useMemo(() => {
    const items: MenuProps['items'] = [];
    const seen = new Set<string>();
    for (const g of visibleGroups) {
      if (g.children) {
        for (const c of g.children) {
          if (c.ready && c.route && !seen.has(c.route)) {
            seen.add(c.route);
            items.push({
              key: c.key,
              icon: c.icon,
              label: c.label,
            });
          }
        }
      }
    }
    return items;
  }, [visibleGroups]);

  const handleMenuClick: MenuProps['onClick'] = ({ key }) => {
    for (const g of visibleGroups) {
      if (g.key === key && !g.children) {
        message.info(`قسم «${g.label}» قريباً في المراحل القادمة`);
        return;
      }
      const child = g.children?.find((c) => c.key === key);
      if (child) {
        if (child.ready && child.route) {
          navigate(child.route, child.key);
        } else {
          message.info(`شاشة «${child.label}» قريباً في المراحل القادمة`);
        }
        return;
      }
    }
  };

  // Accordion handler: keep only ONE open group at a time
  const handleOpenChange = (keys: string[]) => {
    const latest = keys.find((k) => !openGroups.includes(k));
    setOpenGroups(latest ? [latest] : []);
  };

  const visibleFavorites = favorites.filter((r) => {
    if (r.startsWith('admin-') && role !== 'ADMIN') return false;
    return true;
  });

  const favoriteItems: MenuProps['items'] = visibleFavorites.map((r) => ({
    key: `fav-${r}`,
    icon: <StarFilled style={{ color: '#fbbf24' }} />,
    label: ROUTE_TITLES[r],
    onClick: () => navigate(r, r),
  }));

  const renderSidebarInner = (isCollapsed: boolean) => (
    <>
      <div className="erp-sider-brand">
        <img src="/logo.png" alt="Totos Group" />
        {!isCollapsed && (
          <div className="erp-sider-brand-title">Totos Group</div>
        )}
      </div>

      {/* Favorites Section — shown in expanded mode ONLY, with NO duplicate active highlight */}
      {!isCollapsed && visibleFavorites.length > 0 && (
        <>
          <div className="erp-sider-section-title">
            <span>المفضلة</span>
            <StarFilled style={{ color: '#fbbf24', fontSize: 11 }} />
          </div>
          <Menu
            theme="dark"
            mode="inline"
            selectedKeys={[]}
            items={favoriteItems}
            style={{ borderInlineEnd: 0 }}
          />
          <div
            style={{
              height: 1,
              margin: '6px 14px',
              background: 'rgba(255,255,255,0.08)',
            }}
          />
        </>
      )}

      {/* Main Navigation Menu (single highlight only; unique icons with Tooltip when collapsed) */}
      <Menu
        theme="dark"
        mode="inline"
        className="erp-sidebar-menu"
        selectedKeys={[activeMenuKey]}
        openKeys={isCollapsed ? undefined : openGroups}
        onOpenChange={isCollapsed ? undefined : handleOpenChange}
        items={isCollapsed ? collapsedMenuItems : expandedMenuItems}
        onClick={handleMenuClick}
        style={{ borderInlineEnd: 0, paddingTop: isCollapsed ? 8 : 0, paddingBottom: 24 }}
      />
    </>
  );

  const mobileQueueCount =
    activeRoute === 'mobile-ops'
      ? role === 'PURCHASE'
        ? orders.filter((o) => o.status === 'مطلوب شراء').length
        : pendingOrdersCount
      : openTasksCount;

  if (!authChecked) {
    return (
      <ConfigProvider direction="rtl" locale={arEG} theme={buildErpTheme(darkMode)}>
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#0f1419',
            color: '#ffffff',
            fontSize: 15,
            fontWeight: 700,
          }}
        >
          جارٍ التحقق من جلسة الدخول...
        </div>
      </ConfigProvider>
    );
  }

  if (!currentUser) {
    return (
      <ConfigProvider direction="rtl" locale={arEG} theme={buildErpTheme(darkMode)}>
        <LoginPage externalError={authError} />
      </ConfigProvider>
    );
  }

  return (
    <ConfigProvider direction="rtl" locale={arEG} theme={buildErpTheme(darkMode)}>
      <Layout style={{ minHeight: '100vh' }}>
        {/* Desktop Collapsible Dark Sidebar */}
        {!isMobile && (
          <Sider
            collapsible
            collapsed={collapsed}
            onCollapse={setCollapsed}
            width={252}
            collapsedWidth={72}
            className="erp-sider"
            style={{ position: 'sticky', top: 0, height: '100vh', overflow: 'auto' }}
          >
            {renderSidebarInner(collapsed)}
          </Sider>
        )}

        {/* Mobile Navigation Drawer */}
        <Drawer
          placement="right"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          width={272}
          styles={{ body: { padding: 0, background: '#0f1419' }, header: { display: 'none' } }}
        >
          {renderSidebarInner(false)}
        </Drawer>

        <Layout>
          {/* Single Unified Top Header */}
          <Header
            className={`erp-header ${isMobile ? 'erp-mobile-unified-header' : ''}`}
          >
            <Space size={10}>
              {isMobile ? (
                <>
                  <Button
                    type="text"
                    icon={<MenuOutlined style={{ color: '#ffffff', fontSize: 18 }} />}
                    onClick={() => setDrawerOpen(true)}
                  />
                  <img
                    src="/logo.png"
                    alt="Totos Group"
                    style={{ width: 26, height: 26, borderRadius: 6, objectFit: 'contain' }}
                  />
                  <Text strong style={{ color: '#ffffff', fontSize: 15 }}>
                    {ROUTE_TITLES[activeRoute]}
                  </Text>
                </>
              ) : (
                <>
                  <Tooltip title={collapsed ? 'توسيع القائمة' : 'طي القائمة'}>
                    <Button
                      type="text"
                      aria-label={collapsed ? 'توسيع القائمة' : 'طي القائمة'}
                      icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                      onClick={() => setCollapsed((c) => !c)}
                    />
                  </Tooltip>
                  <Text strong style={{ fontSize: 16 }}>
                    {ROUTE_TITLES[activeRoute]}
                  </Text>
                </>
              )}
            </Space>

            <Space size={8}>
              {isMobile ? (
                <>
                  <Badge count={mobileQueueCount} color="#f97316" showZero />
                  <Button
                    type="text"
                    icon={<SearchOutlined style={{ color: '#e2e8f0' }} />}
                    onClick={() => setQuickSearchOpen(true)}
                  />
                  <Button
                    type="text"
                    aria-label="تسجيل الخروج"
                    icon={<LogoutOutlined style={{ color: '#f87171' }} />}
                    onClick={() => logoutUser()}
                  />
                </>
              ) : (
                <>
                  <Button
                    icon={<SearchOutlined />}
                    onClick={() => setQuickSearchOpen(true)}
                  >
                    بحث سريع{' '}
                    <Tag style={{ marginInlineStart: 6, marginInlineEnd: 0, fontSize: 11 }}>
                      <LtrValue value="Ctrl+K" />
                    </Tag>
                  </Button>

                  <Tag color="orange" style={{ margin: 0, fontWeight: 700 }}>
                    {currentUser.name} · {currentUser.teamName}
                  </Tag>

                  <Tooltip title={darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}>
                    <Button
                      shape="circle"
                      aria-label={darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}
                      icon={
                        darkMode ? (
                          <BulbFilled style={{ color: '#fb923c' }} />
                        ) : (
                          <BulbOutlined />
                        )
                      }
                      onClick={() => setDarkMode((d) => !d)}
                    />
                  </Tooltip>

                  <Tooltip title="تسجيل الخروج">
                    <Button
                      danger
                      type="text"
                      icon={<LogoutOutlined />}
                      onClick={() => logoutUser()}
                    >
                      خروج
                    </Button>
                  </Tooltip>
                </>
              )}
            </Space>
          </Header>

          <Content
            style={{
              padding:
                isMobile && (activeRoute === 'mobile-ops' || activeRoute === 'task-calendar')
                  ? 0
                  : isMobile
                  ? 10
                  : 18,
              maxWidth: 1600,
              width: '100%',
              margin: '0 auto',
            }}
          >
            {activeRoute === 'dashboard' && (
              <DashboardPage
                role={role}
                orders={orders}
                tasks={tasks}
                activities={activities}
                defaultAssignee={defaultAssignee}
                simState={simState}
                onRetry={() => setSimState('ready')}
                onNavigate={(r) => navigate(r)}
                onUpdateTaskStatus={handleUpdateTaskStatus}
              />
            )}

            {activeRoute === 'amazon-orders' && (
              <AmazonOrdersWebPage
                orders={orders}
                reviewQueue={reviewQueue}
                simState={ordersLoading ? 'loading' : simState}
                onRetry={() => {
                  setSimState('ready');
                  refreshOrders();
                }}
                onDecideOrder={handleDecideOrder}
                onUndoOrder={handleUndoOrder}
                onBulkDecide={handleBulkDecide}
                onIngestSamples={handleIngestSampleOrders}
                onResolveReviewItem={handleResolveReviewItem}
                onRefreshOrders={refreshOrders}
                initialSelectedOrderId={selectedOrderId}
              />
            )}

            {activeRoute === 'mobile-ops' && (
              <MobileOpsDecisionPage
                orders={orders}
                role={role}
                onChangeRole={setRole}
                simState={simState}
                onRetry={() => setSimState('ready')}
                onDecideOrder={handleDecideOrder}
                onUndoOrder={handleUndoOrder}
                onNavigate={(r) => navigate(r)}
              />
            )}

            {activeRoute === 'amazon-purchasing' && (
              <PurchasingPage
                role={role}
                simState={simState}
                onRetry={() => setSimState('ready')}
                onOrdersMutated={refreshOrders}
                onNavigate={(r) => navigate(r)}
              />
            )}

            {activeRoute === 'amazon-custody' && (
              <CustodyPage
                role={role}
                simState={simState}
                onRetry={() => setSimState('ready')}
                onNavigate={(r) => navigate(r)}
              />
            )}

            {activeRoute === 'task-calendar' && (
              <TaskCalendarPage
                tasks={tasks}
                defaultAssignee={defaultAssignee}
                onChangeDefaultAssignee={setDefaultAssignee}
                simState={simState}
                onRetry={() => setSimState('ready')}
                onUpdateTaskStatus={handleUpdateTaskStatus}
                onCreateTask={handleCreateTask}
                onNavigate={(r) => navigate(r)}
                isNarrowViewport={isMobile}
                initialSelectedTaskId={selectedTaskId}
              />
            )}

            {activeRoute === 'admin-users' && (
              <UsersPage
                role={role}
                simState={simState}
                onRetry={() => setSimState('ready')}
              />
            )}

            {activeRoute === 'admin-roles' && (
              <PermissionsPage
                role={role}
                defaultAssignee={defaultAssignee}
                onChangeDefaultAssignee={setDefaultAssignee}
                simState={simState}
                onRetry={() => setSimState('ready')}
              />
            )}

            {activeRoute === 'admin-audit' && (
              <AuditLogPage
                role={role}
                simState={simState}
                onRetry={() => setSimState('ready')}
              />
            )}
          </Content>
        </Layout>
      </Layout>

      <QuickSearchModal
        open={quickSearchOpen}
        onClose={() => setQuickSearchOpen(false)}
        navEntries={searchEntries}
        orders={orders}
        tasks={tasks}
        onNavigate={(r) => navigate(r)}
        onSelectOrder={(orderId) => {
          setSelectedOrderId(orderId);
          navigate('amazon-orders');
        }}
        onSelectTask={(taskId) => {
          setSelectedTaskId(taskId);
          navigate('task-calendar');
        }}
      />
    </ConfigProvider>
  );
};

export default App;
