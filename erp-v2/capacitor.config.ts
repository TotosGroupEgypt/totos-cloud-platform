import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.totosgroup.erp',
  appName: 'Totos Group ERP',
  webDir: 'dist',
  server: {
    // Allows connecting to local dev server / Firebase Emulator in debug APK testing
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#0f1419',
  },
};

export default config;
