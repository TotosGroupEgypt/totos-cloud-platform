import path from 'node:path';
import express from 'express';
import { ROOT_DIR } from './src/server/context.js';
import { registerCoreRoutes } from './src/server/routes/core.js';
import { registerAmazonRoutes } from './src/server/routes/amazon.js';
import { registerScooterRoutes } from './src/server/routes/scooter.js';
import { registerPropertyRoutes } from './src/server/routes/property.js';
import { registerLodgeRoutes } from './src/server/routes/lodge.js';

const app = express();
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com; frame-src 'self' https://tuned-algebra-n3zd3.firebaseapp.com https://accounts.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
  );
  next();
});

// Higher body limit strictly scoped to private file uploads; tighter global cap elsewhere.
app.use('/api/files', express.json({ limit: '1.5mb' }));
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(ROOT_DIR, 'public')));

registerCoreRoutes(app);
registerAmazonRoutes(app);
registerScooterRoutes(app);
registerPropertyRoutes(app);
registerLodgeRoutes(app);

// SPA fallback
app.get('*', (_req, res) => {
  res.sendFile(path.join(ROOT_DIR, 'public', 'index.html'));
});

// Clean JSON/payload error responses without leaking stack traces
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ success: false, error: 'صيغة JSON غير صالحة.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ success: false, error: 'حجم الطلب يتجاوز الحد المسموح.' });
  }
  console.error('[express_error]', err);
  return res.status(500).json({ success: false, error: 'حدث خطأ داخلي في الخادم.' });
});

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`Totos Group Platform listening at http://localhost:${PORT}`);
});
