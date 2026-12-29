import { initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  connectAuthEmulator,
  getAuth,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';

const API_BASE_STORAGE_KEY = 'totos_erp_api_base';
const AUTH_EMULATOR_STORAGE_KEY = 'totos_erp_auth_emulator_url';

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '10.0.2.2' ||
    hostname.startsWith('192.168.') ||
    hostname.startsWith('10.') ||
    hostname.endsWith('.local')
  );
}

/**
 * Compile-time + runtime guard:
 * Emulator mode and quick-fill helpers are COMPLETELY IMPOSSIBLE in production builds
 * because VITE_ALLOW_EMULATOR is undefined in `vite build` (production mode),
 * causing Vite to dead-code eliminate emulator paths entirely.
 */
export const IS_EMULATOR_ALLOWED =
  import.meta.env.VITE_ALLOW_EMULATOR === 'true' &&
  typeof window !== 'undefined' &&
  isLocalHostname(window.location.hostname);

export function getApiBaseUrl(): string {
  if (IS_EMULATOR_ALLOWED && typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, '');
  }
  return '';
}

export function setApiBaseUrl(url: string) {
  if (!IS_EMULATOR_ALLOWED || typeof window === 'undefined') return;
  const clean = url.trim().replace(/\/+$/, '');
  if (clean) window.localStorage.setItem(API_BASE_STORAGE_KEY, clean);
  else window.localStorage.removeItem(API_BASE_STORAGE_KEY);
}

export function getAuthEmulatorUrl(): string {
  if (!IS_EMULATOR_ALLOWED) return '';
  const saved = window.localStorage.getItem(AUTH_EMULATOR_STORAGE_KEY)?.trim();
  if (saved) return saved.replace(/\/+$/, '');
  return (import.meta.env.VITE_AUTH_EMULATOR_URL || 'http://127.0.0.1:9099').replace(/\/+$/, '');
}

export function setAuthEmulatorUrl(url: string) {
  if (!IS_EMULATOR_ALLOWED || typeof window === 'undefined') return;
  const clean = url.trim().replace(/\/+$/, '');
  if (clean) window.localStorage.setItem(AUTH_EMULATOR_STORAGE_KEY, clean);
  else window.localStorage.removeItem(AUTH_EMULATOR_STORAGE_KEY);
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'demo-local-api-key',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'demo-totos-erp.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'demo-totos-erp',
};

const app = initializeApp(firebaseConfig);
export const clientAuth: Auth = getAuth(app);

let emulatorConnected = false;
if (IS_EMULATOR_ALLOWED && !emulatorConnected) {
  connectAuthEmulator(clientAuth, getAuthEmulatorUrl(), { disableWarnings: true });
  emulatorConnected = true;
}

export async function loginWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(clientAuth, email.trim(), password);
}

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  return signInWithPopup(clientAuth, provider);
}

export async function logoutUser() {
  return signOut(clientAuth);
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string> {
  const user = clientAuth.currentUser;
  if (!user) throw new Error('يرجى تسجيل الدخول أولاً');
  return user.getIdToken(forceRefresh);
}
