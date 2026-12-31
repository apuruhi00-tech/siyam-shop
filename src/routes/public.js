import express from 'express';
import { db, getSettingsObject, hashPassword, verifyPassword } from '../db.js';
import { setSessionCookie, clearSessionCookie } from '../auth.js';

const router = express.Router();

function enrichProducts(products) {
  if (!products.length) return [];

  const catLinks = db
    .prepare(
      `SELECT pc.product_id, c.id as category_id, c.name, c.slug
       FROM product_categories pc
       JOIN categories c ON c.id = pc.category_id
       WHERE c.is_active = 1
       ORDER BY c.sort_order ASC, c.id ASC`
    )
    .all();

  const pkgs = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM license_keys lk WHERE lk.package_id = p.id AND lk.status = 'available') as stock_count
       FROM packages p
       WHERE p.is_active = 1
       ORDER BY p.sort_order ASC, p.price_usd ASC, p.id ASC`
    )
    .all();

  const catsByProduct = new Map();
  for (const row of catLinks) {
    if (!catsByProduct.has(row.product_id)) catsByProduct.set(row.product_id, []);
    catsByProduct.get(row.product_id).push({
      id: row.category_id,
      name: row.name,
      slug: row.slug
    });
  }

  const pkgsByProduct = new Map();
  for (const row of pkgs) {
    if (!pkgsByProduct.has(row.product_id)) pkgsByProduct.set(row.product_id, []);
    pkgsByProduct.get(row.product_id).push(row);
  }

  return products.map((prod) => {
    const pPkgs = pkgsByProduct.get(prod.id) || [];
    const minPrice = pPkgs.length
      ? Math.min(...pPkgs.map((x) => Number(x.price_usd)))
      : 0;
    const totalStock = pPkgs.reduce((acc, x) => acc + Number(x.stock_count || 0), 0);
    return {
      ...prod,
      categories: catsByProduct.get(prod.id) || [],
      packages: pPkgs,
      min_price_usd: minPrice,
      total_stock: totalStock
    };
  });
}

router.get('/storefront', (_req, res) => {
  const settings = getSettingsObject();
  const banners = db
    .prepare('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const categories = db
    .prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const products = db
    .prepare(
      "SELECT * FROM products WHERE status != 'hidden' ORDER BY sort_order ASC, id DESC"
    )
    .all();
  const paymentMethods = db
    .prepare('SELECT * FROM payment_methods WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const recentOrders = db
    .prepare(
      `SELECT order_code, customer_name, product_title, package_label, status, created_at
       FROM orders
       WHERE status = 'completed'
       ORDER BY id DESC
       LIMIT 10`
    )
    .all();

  res.json({
    settings,
    banners,
    categories,
    products: enrichProducts(products),
    payment_methods: paymentMethods,
    recent_orders: recentOrders
  });
});

router.get('/products/:slug', (req, res) => {
  const prod = db
    .prepare("SELECT * FROM products WHERE slug = ? AND status != 'hidden'")
    .get(req.params.slug);
  if (!prod) {
    return res.status(404).json({ error: 'Product not found.' });
  }
  const [enriched] = enrichProducts([prod]);
  const paymentMethods = db
    .prepare('SELECT * FROM payment_methods WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const settings = getSettingsObject();

  res.json({
    product: enriched,
    payment_methods: paymentMethods,
    settings
  });
});

router.get('/recent-orders', (_req, res) => {
  const recentOrders = db
    .prepare(
      `SELECT order_code, customer_name, product_title, package_label, status, created_at
       FROM orders
       WHERE status = 'completed'
       ORDER BY id DESC
       LIMIT 10`
    )
    .all();
  res.json({ recent_orders: recentOrders });
});

router.post('/promo/validate', (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: 'Please enter a promo code.' });
  }
  const promo = db
    .prepare('SELECT * FROM promo_codes WHERE UPPER(code) = ? AND is_active = 1')
    .get(code);
  if (!promo) {
    return res.status(404).json({ error: 'Invalid or inactive promo code.' });
  }
  if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) {
    return res.status(400).json({ error: 'This promo code has reached its usage limit.' });
  }
  res.json({
    valid: true,
    promo: {
      code: promo.code,
      discount_type: promo.discount_type,
      discount_value: promo.discount_value
    }
  });
});

router.get('/me', (req, res) => {
  const settings = getSettingsObject();
  const paymentMethods = db
    .prepare('SELECT * FROM payment_methods WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  res.json({
    user: req.user || null,
    settings,
    payment_methods: paymentMethods
  });
});

router.post('/auth/register', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!name || name.length < 2) {
    return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
  }
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, role, wallet_balance, created_at)
       VALUES (?, ?, ?, 'customer', 0, ?)`
    )
    .run(name, email, hashPassword(password), now);

  const user = db
    .prepare('SELECT id, name, email, role, wallet_balance, created_at FROM users WHERE id = ?')
    .get(Number(result.lastInsertRowid));

  setSessionCookie(res, user);
  res.status(201).json({ user });
});

router.post('/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const user = {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    role: userRow.role,
    wallet_balance: userRow.wallet_balance,
    created_at: userRow.created_at
  };
  setSessionCookie(res, user);
  res.json({ user });
});

router.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

export default router;
