import { theme, ThemeConfig } from 'antd';

export function buildErpTheme(darkMode: boolean): ThemeConfig {
  return {
    algorithm: darkMode ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: '#f97316',
      colorInfo: '#2563eb',
      colorSuccess: '#16a34a',
      colorWarning: '#d97706',
      colorError: '#dc2626',
      colorText: darkMode ? '#f8fafc' : '#0f172a',
      colorTextSecondary: darkMode ? '#cbd5e1' : '#475569',
      colorTextTertiary: darkMode ? '#94a3b8' : '#64748b',
      borderRadius: 10,
      fontFamily: "'Cairo', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      fontSize: 14,
      colorBgLayout: darkMode ? '#0b0f14' : '#f5f7fa',
      colorBgContainer: darkMode ? '#141a22' : '#ffffff',
      colorBorderSecondary: darkMode ? '#242e3b' : '#e8edf3',
    },
    components: {
      Layout: {
        siderBg: '#0f1419',
        triggerBg: '#182029',
        headerBg: darkMode ? '#141a22' : '#ffffff',
        headerPadding: '0 20px',
      },
      Menu: {
        darkItemBg: '#0f1419',
        darkSubMenuItemBg: '#0b0f14',
        darkItemSelectedBg: 'rgba(249, 115, 22, 0.16)',
        darkItemSelectedColor: '#fb923c',
        darkItemColor: '#cbd5e1',
        darkItemHoverColor: '#ffffff',
      },
      Card: {
        borderRadiusLG: 12,
      },
      Table: {
        headerBg: darkMode ? '#1a222d' : '#f8fafc',
        rowHoverBg: darkMode ? '#1e2836' : '#fff7ed',
      },
      Button: {
        fontWeight: 600,
      },
    },
  };
}
