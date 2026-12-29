import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { OperationType } from './state.js';
import { esc, openModal, toast } from './utils.js';

let auth = null;
let db = null;

export function getAuthInstance() {
  return auth;
}

export function getDbInstance() {
  return db;
}

export async function initFirebaseClient() {
  const cfgRes = await fetch('/api/client-config');
  const firebaseConfig = await cfgRes.json();
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  try {
    const redirectRes = await getRedirectResult(auth);
    if (redirectRes?.user) {
      toast('تم تسجيل الدخول بنجاح ✅');
    }
  } catch (err) {
    if (err?.code && err.code !== 'auth/no-auth-event') {
      toast(`تعذر إتمام تسجيل الدخول: ${err.message || err.code}`, true);
    }
  }
  return { auth, db };
}

export function handleAuthChanges(handler) {
  onAuthStateChanged(auth, async (fbUser) => {
    if (fbUser && db) {
      try {
        await getDocFromServer(doc(db, 'users', fbUser.uid));
      } catch (err) {
        if (String(err?.message || '').includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
        }
      }
    }
    await handler(fbUser);
  });
}

export async function doSignOut() {
  if (!auth) return;
  await signOut(auth);
}

export function handleFirestoreError(error, operationType, path) {
  const u = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid || null,
      email: u?.email || null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
    },
  };
  console.error('Data Access Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function showBrowserSigninFallback() {
  const link = document.getElementById('open-browser-signin');
  if (!link) return;
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') url.hostname = 'localhost';
  link.href = url.toString();
  link.style.display = 'inline-flex';
}

export async function doGoogleSignIn() {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return null;
  }
  if (window.self !== window.top) showBrowserSigninFallback();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const res = await signInWithPopup(auth, provider);
    toast('تم تسجيل الدخول بنجاح ✅');
    return res.user;
  } catch (err) {
    const code = err?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported'
    ) {
      try {
        await signInWithRedirect(auth, provider);
        return null;
      } catch (redirErr) {
        showBrowserSigninFallback();
        toast(`تعذر تسجيل الدخول: ${redirErr?.message || redirErr?.code || code}`, true);
        return null;
      }
    }
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    ) {
      showBrowserSigninFallback();
    }
    toast(`تعذر تسجيل الدخول: ${err?.message || code}`, true);
    return null;
  }
}

export async function api(path, options = {}) {
  if (!auth?.currentUser) {
    const u = await doGoogleSignIn();
    if (!u) throw new Error('يجب تسجيل الدخول للمتابعة.');
  }
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await res
    .json()
    .catch(() => ({ success: false, error: 'استجابة غير صالحة من الخادم.' }));
  if (!res.ok || data.success === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر معالجة الصورة.'));
    img.src = dataUrl;
  });
}

export async function compressImageIfNeeded(file, maxLength = 750000) {
  const originalUrl = await readFileAsDataUrl(file);
  if (!file.type || !file.type.startsWith('image/') || originalUrl.length <= maxLength) {
    return { dataUrl: originalUrl, mimeType: file.type || 'application/octet-stream' };
  }
  const img = await loadImage(originalUrl);
  const canvas = document.createElement('canvas');
  let scale = Math.min(1, 1400 / Math.max(img.width, img.height, 1));
  let quality = 0.78;
  for (let i = 0; i < 4; i += 1) {
    const w = Math.max(200, Math.round(img.width * scale));
    const h = Math.max(200, Math.round(img.height * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const compressed = canvas.toDataURL('image/jpeg', quality);
    if (compressed.length <= maxLength) {
      return { dataUrl: compressed, mimeType: 'image/jpeg' };
    }
    scale *= 0.8;
    quality = Math.max(0.5, quality - 0.12);
  }
  throw new Error('حجم الملف كبير جداً، يرجى اختيار صورة أو ملف أصغر من 600KB.');
}

export async function uploadPrivateFile(file, division, requiredPerm) {
  if (!file || !file.size) return '';
  const { dataUrl, mimeType } = await compressImageIfNeeded(file);
  if (dataUrl.length > 850000) {
    throw new Error('الملف يتجاوز الحد المسموح (600KB).');
  }
  const res = await api('/api/files', {
    method: 'POST',
    body: {
      fileName: file.name || 'document',
      mimeType,
      dataUrl,
      division,
      requiredPerm,
    },
  });
  return res.fileId;
}

const SAFE_IMG_DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_FILE_DATA_URL_RE = /^data:(?:application\/pdf|image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/=]+$/i;

export async function viewPrivateFile(fileId) {
  try {
    const res = await api(`/api/files/${encodeURIComponent(fileId)}`);
    const dataUrl = typeof res.dataUrl === 'string' ? res.dataUrl : '';
    if (!SAFE_FILE_DATA_URL_RE.test(dataUrl)) {
      toast('صيغة الملف الخاص غير صالحة أو غير آمنة للعرض.', true);
      return;
    }
    openModal(`
      <div class="card-head">
        <h3 class="card-title">🔒 ${esc(res.fileName)}</h3>
        <button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button>
      </div>
      ${
        res.mimeType.startsWith('image/') && SAFE_IMG_DATA_URL_RE.test(dataUrl)
          ? `<img src="${esc(dataUrl)}" alt="${esc(res.fileName)}" style="width:100%; border-radius:10px; border:1px solid var(--border);" />`
          : `<a class="btn btn-primary" href="${esc(dataUrl)}" download="${esc(res.fileName)}">تحميل الملف الخاص</a>`
      }
    `);
  } catch (err) {
    toast(err.message, true);
  }
}
