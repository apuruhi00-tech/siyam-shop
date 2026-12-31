import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './src/db.js';
import { attachUser } from './src/auth.js';
import publicRoutes from './src/routes/public.js';
import userRoutes from './src/routes/user.js';
import adminRoutes from './src/routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(attachUser);

app.use('/api', publicRoutes);
app.use('/api', userRoutes);
app.use('/api/admin', adminRoutes);

app.use(express.static(publicDir, { extensions: ['html'] }));

// Clean page routes matching storefront paths
const cleanPages = {
  '/': 'index.html',
  '/login': 'login.html',
  '/register': 'register.html',
  '/account': 'account.html',
  '/wallet': 'wallet.html',
  '/key-reset': 'key-reset.html',
  '/terms': 'terms.html',
  '/privacy': 'terms.html',
  '/admin': 'admin.html'
};

app.get('/favicon.ico', (_req, res) => {
  res.sendFile(path.join(publicDir, 'assets', 'logo.jpg'));
});

for (const [route, file] of Object.entries(cleanPages)) {
  app.get(route, (_req, res) => {
    res.sendFile(path.join(publicDir, file));
  });
}

app.get('/product/:slug', (_req, res) => {
  res.sendFile(path.join(publicDir, 'product.html'));
});

// Fallback 404 for unknown API paths
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`SIYAM SHOP server running at http://localhost:${PORT}`);
});
