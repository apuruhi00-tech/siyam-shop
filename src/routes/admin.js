import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, getSettingsObject, hashPassword, slugify } from '../db.js';
import { requireAdmin } from '../auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(__dirname, '..', '..', 'public', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext) ? ext : '.png';
    cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }
});

const router = express.Router();
router.use(requireAdmin);

router.post('/upload', upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select an image file to upload.' });
  }
  res.json({ url: `/uploads/${req.file.filename}` });
});

router.get('/overview', (_req, res) => {
  const stats = {
    total_revenue_usd:
      db.prepare("SELECT COALESCE(SUM(total_usd), 0) as v FROM orders WHERE status = 'completed'").get().v || 0,
    total_orders: db.prepare('SELECT COUNT(*) as c FROM orders').get().c,
    pending_orders: db.prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'pending'").get().c,
    pending_topups: db.prepare("SELECT COUNT(*) as c FROM wallet_topups WHERE status = 'pending'").get().c,
    pending_resets: db.prepare("SELECT COUNT(*) as c FROM key_resets WHERE status = 'pending'").get().c,
    active_products: db.prepare("SELECT COUNT(*) as c FROM products WHERE status = 'active'").get().c,
    total_products: db.prepare('SELECT COUNT(*) as c FROM products').get().c,
    sample_products: db.prepare('SELECT COUNT(*) as c FROM products WHERE is_sample = 1').get().c,
    available_keys: db.prepare("SELECT COUNT(*) as c FROM license_keys WHERE status = 'available'").get().c,
    total_users: db.prepare('SELECT COUNT(*) as c FROM users').get().c
  };
  const recentOrders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 6').all();
  res.json({ stats, recent_orders: recentOrders });
});

// --- CATEGORIES ---
router.get('/categories', (_req, res) => {
  const categories = db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM product_categories pc WHERE pc.category_id = c.id) as product_count
       FROM categories c
       ORDER BY c.sort_order ASC, c.id ASC`
    )
    .all();
  res.json({ categories });
});

router.post('/categories', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const icon = String(req.body?.icon || 'grid').trim();
  const sortOrder = Number(req.body?.sort_order || 0);
  const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

  if (!name) return res.status(400).json({ error: 'Category name is required.' });

  let slug = slugify(req.body?.slug || name);
  const exists = db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug);
  if (exists) slug = `${slug}-${crypto.randomInt(10, 99)}`;

  const r = db
    .prepare('INSERT INTO categories (name, slug, icon, sort_order, is_active) VALUES (?, ?, ?, ?, ?)')
    .run(name, slug, icon, sortOrder, isActive);
  res.status(201).json({
    category: db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(r.lastInsertRowid))
  });
});

router.put('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Category not found.' });

  const name = String(req.body?.name ?? existing.name).trim();
  const icon = String(req.body?.icon ?? existing.icon).trim();
  const sortOrder = Number(req.body?.sort_order ?? existing.sort_order);
  const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;

  db.prepare('UPDATE categories SET name = ?, icon = ?, sort_order = ?, is_active = ? WHERE id = ?').run(
    name,
    icon,
    sortOrder,
    isActive,
    id
  );
  res.json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(id) });
});

router.delete('/categories/:id', (req, res) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- PRODUCTS & PACKAGES ---
router.get('/products', (_req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY sort_order ASC, id DESC').all();
  const catLinks = db.prepare('SELECT product_id, category_id FROM product_categories').all();
  const pkgs = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM license_keys lk WHERE lk.package_id = p.id AND lk.status = 'available') as available_keys,
        (SELECT COUNT(*) FROM license_keys lk WHERE lk.package_id = p.id AND lk.status = 'sold') as sold_keys
       FROM packages p
       ORDER BY p.sort_order ASC, p.price_usd ASC, p.id ASC`
    )
    .all();

  const catsMap = new Map();
  for (const row of catLinks) {
    if (!catsMap.has(row.product_id)) catsMap.set(row.product_id, []);
    catsMap.get(row.product_id).push(row.category_id);
  }
  const pkgsMap = new Map();
  for (const row of pkgs) {
    if (!pkgsMap.has(row.product_id)) pkgsMap.set(row.product_id, []);
    pkgsMap.get(row.product_id).push(row);
  }

  const enriched = products.map((p) => ({
    ...p,
    category_ids: catsMap.get(p.id) || [],
    packages: pkgsMap.get(p.id) || []
  }));
  res.json({ products: enriched });
});

router.post('/products', (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Product title is required.' });

  let slug = slugify(req.body?.slug || title);
  const slugHit = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
  if (slugHit) slug = `${slug}-${crypto.randomInt(100, 999)}`;

  const description = String(req.body?.description || '').trim();
  const imageUrl = String(req.body?.image_url || '/assets/prod-1.jpg').trim() || '/assets/prod-1.jpg';
  const setupUrl = String(req.body?.setup_url || '').trim();
  const setupNotes = String(req.body?.setup_notes || '').trim();
  const rulesText = String(req.body?.rules_text || 'Instant key delivery.').trim();
  const status = ['active', 'maintenance', 'hidden'].includes(req.body?.status)
    ? req.body.status
    : 'active';
  const fulfillmentMode = ['auto_or_manual', 'stock_only', 'manual'].includes(req.body?.fulfillment_mode)
    ? req.body.fulfillment_mode
    : 'auto_or_manual';
  const sortOrder = Number(req.body?.sort_order || 0);
  const categoryIds = Array.isArray(req.body?.category_ids)
    ? req.body.category_ids.map(Number).filter(Boolean)
    : [];
  const packagesInput = Array.isArray(req.body?.packages) ? req.body.packages : [];

  if (!packagesInput.length) {
    return res.status(400).json({ error: 'Please add at least one pricing package.' });
  }

  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    const resProd = db
      .prepare(
        `INSERT INTO products (title, slug, description, image_url, setup_url, setup_notes, rules_text, status, is_sample, fulfillment_mode, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        title,
        slug,
        description,
        imageUrl,
        setupUrl,
        setupNotes,
        rulesText,
        status,
        fulfillmentMode,
        sortOrder,
        now
      );
    const productId = Number(resProd.lastInsertRowid);

    const insCat = db.prepare(
      'INSERT OR IGNORE INTO product_categories (product_id, category_id) VALUES (?, ?)'
    );
    for (const cid of categoryIds) insCat.run(productId, cid);

    const insPkg = db.prepare(
      'INSERT INTO packages (product_id, label, price_usd, is_active, sort_order) VALUES (?, ?, ?, ?, ?)'
    );
    packagesInput.forEach((pkg, idx) => {
      const lbl = String(pkg.label || '').trim();
      const price = Math.max(0, Number(pkg.price_usd || 0));
      if (lbl) {
        insPkg.run(productId, lbl, price, pkg.is_active === false ? 0 : 1, idx + 1);
      }
    });

    db.exec('COMMIT');
    res.status(201).json({ id: productId, slug });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.put('/products/:id', (req, res) => {
  const productId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!existing) return res.status(404).json({ error: 'Product not found.' });

  const title = String(req.body?.title ?? existing.title).trim();
  const slugInput = req.body?.slug ? slugify(req.body.slug) : existing.slug;
  const slugConflict = db
    .prepare('SELECT id FROM products WHERE slug = ? AND id != ?')
    .get(slugInput, productId);
  const finalSlug = slugConflict ? `${slugInput}-${productId}` : slugInput;

  const description = String(req.body?.description ?? existing.description).trim();
  const imageUrl = String(req.body?.image_url ?? existing.image_url).trim() || '/assets/prod-1.jpg';
  const setupUrl = String(req.body?.setup_url ?? existing.setup_url).trim();
  const setupNotes = String(req.body?.setup_notes ?? existing.setup_notes).trim();
  const rulesText = String(req.body?.rules_text ?? existing.rules_text).trim();
  const status = ['active', 'maintenance', 'hidden'].includes(req.body?.status)
    ? req.body.status
    : existing.status;
  const fulfillmentMode = ['auto_or_manual', 'stock_only', 'manual'].includes(
    req.body?.fulfillment_mode
  )
    ? req.body.fulfillment_mode
    : existing.fulfillment_mode;
  const sortOrder = Number(req.body?.sort_order ?? existing.sort_order);

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE products
       SET title = ?, slug = ?, description = ?, image_url = ?, setup_url = ?, setup_notes = ?, rules_text = ?, status = ?, is_sample = 0, fulfillment_mode = ?, sort_order = ?
       WHERE id = ?`
    ).run(
      title,
      finalSlug,
      description,
      imageUrl,
      setupUrl,
      setupNotes,
      rulesText,
      status,
      fulfillmentMode,
      sortOrder,
      productId
    );

    if (Array.isArray(req.body?.category_ids)) {
      db.prepare('DELETE FROM product_categories WHERE product_id = ?').run(productId);
      const insCat = db.prepare(
        'INSERT OR IGNORE INTO product_categories (product_id, category_id) VALUES (?, ?)'
      );
      for (const cid of req.body.category_ids.map(Number).filter(Boolean)) {
        insCat.run(productId, cid);
      }
    }

    if (Array.isArray(req.body?.packages)) {
      const existingPkgs = db.prepare('SELECT id FROM packages WHERE product_id = ?').all(productId);
      const existingIds = new Set(existingPkgs.map((p) => p.id));
      const keptIds = new Set();

      const updPkg = db.prepare(
        'UPDATE packages SET label = ?, price_usd = ?, is_active = ?, sort_order = ? WHERE id = ? AND product_id = ?'
      );
      const insPkg = db.prepare(
        'INSERT INTO packages (product_id, label, price_usd, is_active, sort_order) VALUES (?, ?, ?, ?, ?)'
      );

      req.body.packages.forEach((pkg, idx) => {
        const lbl = String(pkg.label || '').trim();
        const price = Math.max(0, Number(pkg.price_usd || 0));
        const active = pkg.is_active === false || pkg.is_active === 0 ? 0 : 1;
        if (!lbl) return;

        if (pkg.id && existingIds.has(Number(pkg.id))) {
          const pid = Number(pkg.id);
          keptIds.add(pid);
          updPkg.run(lbl, price, active, idx + 1, pid, productId);
        } else {
          const r = insPkg.run(productId, lbl, price, active, idx + 1);
          keptIds.add(Number(r.lastInsertRowid));
        }
      });

      const delPkg = db.prepare('DELETE FROM packages WHERE id = ? AND product_id = ?');
      for (const oldId of existingIds) {
        if (!keptIds.has(oldId)) {
          delPkg.run(oldId, productId);
        }
      }
    }

    db.exec('COMMIT');
    res.json({ ok: true, slug: finalSlug });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.delete('/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

router.post('/products/clear-samples', (_req, res) => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const info = db.prepare('DELETE FROM products WHERE is_sample = 1').run();
    db.prepare(
      "INSERT INTO site_settings (key, value) VALUES ('samples_cleared', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'"
    ).run();
    db.exec('COMMIT');
    res.json({ deleted: info.changes });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// --- LICENSE KEYS ---
router.get('/keys', (req, res) => {
  const productId = req.query.product_id ? Number(req.query.product_id) : null;
  const packageId = req.query.package_id ? Number(req.query.package_id) : null;
  const status = req.query.status ? String(req.query.status) : null;

  let sql = `
    SELECT lk.*, p.title as product_title, pkg.label as package_label
    FROM license_keys lk
    JOIN products p ON p.id = lk.product_id
    JOIN packages pkg ON pkg.id = lk.package_id
    WHERE 1=1
  `;
  const params = [];
  if (productId) {
    sql += ' AND lk.product_id = ?';
    params.push(productId);
  }
  if (packageId) {
    sql += ' AND lk.package_id = ?';
    params.push(packageId);
  }
  if (status && ['available', 'sold'].includes(status)) {
    sql += ' AND lk.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY lk.id DESC LIMIT 300';

  const keys = db.prepare(sql).all(...params);
  res.json({ keys });
});

router.post('/keys/bulk', (req, res) => {
  const productId = Number(req.body?.product_id);
  const packageId = Number(req.body?.package_id);
  const rawText = String(req.body?.keys_text || '');

  const pkg = db
    .prepare('SELECT id FROM packages WHERE id = ? AND product_id = ?')
    .get(packageId, productId);
  if (!pkg) {
    return res.status(404).json({ error: 'Selected product & package combination not found.' });
  }

  const lines = rawText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!lines.length) {
    return res.status(400).json({ error: 'Paste at least one license key (one per line).' });
  }

  const now = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO license_keys (product_id, package_id, key_value, status, created_at)
     VALUES (?, ?, ?, 'available', ?)`
  );
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const k of lines) {
      ins.run(productId, packageId, k, now);
    }
    db.exec('COMMIT');
    res.status(201).json({ added: lines.length });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.delete('/keys/:id', (req, res) => {
  db.prepare('DELETE FROM license_keys WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- ORDERS ---
router.get('/orders', (req, res) => {
  const status = String(req.query.status || '');
  let sql = 'SELECT * FROM orders';
  const params = [];
  if (['pending', 'completed', 'rejected'].includes(status)) {
    sql += ' WHERE status = ?';
    params.push(status);
  }
  sql += ' ORDER BY id DESC LIMIT 250';
  const orders = db.prepare(sql).all(...params);
  res.json({ orders });
});

router.post('/orders/:id/approve', (req, res) => {
  const orderId = Number(req.params.id);
  const customKeysText = String(req.body?.custom_keys || '').trim();
  const adminNote = String(req.body?.admin_note || '').trim();
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Order not found.' });
    }
    if (order.status === 'completed') {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Order is already completed.' });
    }

    let keysToDeliver = [];
    if (customKeysText) {
      keysToDeliver = customKeysText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      const stockKeys = db
        .prepare(
          `SELECT id, key_value FROM license_keys
           WHERE product_id = ? AND package_id = ? AND status = 'available'
           ORDER BY id ASC
           LIMIT ?`
        )
        .all(order.product_id, order.package_id, order.quantity);

      if (stockKeys.length < order.quantity) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: `Only ${stockKeys.length} key(s) available in stock for this package (need ${order.quantity}). Add keys in the License Keys tab or paste custom keys during approval.`
        });
      }

      const markSold = db.prepare(
        "UPDATE license_keys SET status = 'sold', order_id = ?, sold_at = ? WHERE id = ?"
      );
      for (const sk of stockKeys) {
        markSold.run(order.id, now, sk.id);
        keysToDeliver.push(sk.key_value);
      }
    }

    db.prepare(
      `UPDATE orders
       SET status = 'completed', delivered_keys = ?, admin_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(JSON.stringify(keysToDeliver), adminNote || 'Verified & delivered by admin.', now, orderId);

    db.exec('COMMIT');
    res.json({ ok: true, delivered_keys: keysToDeliver });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.post('/orders/:id/reject', (req, res) => {
  const orderId = Number(req.params.id);
  const adminNote = String(req.body?.admin_note || 'Payment verification failed or rejected.').trim();
  const refundWallet = req.body?.refund_wallet !== false;
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Order not found.' });
    }
    if (order.status === 'rejected') {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Order already rejected.' });
    }

    if (order.payment_method_code === 'wallet' && order.status === 'pending' && refundWallet) {
      db.prepare('UPDATE users SET wallet_balance = ROUND(wallet_balance + ?, 2) WHERE id = ?').run(
        order.total_usd,
        order.user_id
      );
    }

    db.prepare("UPDATE orders SET status = 'rejected', admin_note = ?, updated_at = ? WHERE id = ?").run(
      adminNote,
      now,
      orderId
    );
    db.exec('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// --- WALLET TOPUPS ---
router.get('/topups', (req, res) => {
  const status = String(req.query.status || '');
  let sql = 'SELECT * FROM wallet_topups';
  const params = [];
  if (['pending', 'approved', 'rejected'].includes(status)) {
    sql += ' WHERE status = ?';
    params.push(status);
  }
  sql += ' ORDER BY id DESC LIMIT 250';
  res.json({ topups: db.prepare(sql).all(...params) });
});

router.post('/topups/:id/approve', (req, res) => {
  const topupId = Number(req.params.id);
  const adminNote = String(req.body?.admin_note || 'Approved by admin.').trim();
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const topup = db.prepare('SELECT * FROM wallet_topups WHERE id = ?').get(topupId);
    if (!topup) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Top-up request not found.' });
    }
    if (topup.status !== 'pending') {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: `Top-up already ${topup.status}.` });
    }

    db.prepare("UPDATE wallet_topups SET status = 'approved', admin_note = ?, updated_at = ? WHERE id = ?").run(
      adminNote,
      now,
      topupId
    );
    db.prepare('UPDATE users SET wallet_balance = ROUND(wallet_balance + ?, 2) WHERE id = ?').run(
      topup.amount_usd,
      topup.user_id
    );

    db.exec('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.post('/topups/:id/reject', (req, res) => {
  const topupId = Number(req.params.id);
  const adminNote = String(req.body?.admin_note || 'Invalid or unverified TrxID.').trim();
  const now = new Date().toISOString();
  const topup = db.prepare('SELECT * FROM wallet_topups WHERE id = ?').get(topupId);
  if (!topup) return res.status(404).json({ error: 'Top-up request not found.' });
  if (topup.status !== 'pending') return res.status(400).json({ error: `Already ${topup.status}.` });

  db.prepare("UPDATE wallet_topups SET status = 'rejected', admin_note = ?, updated_at = ? WHERE id = ?").run(
    adminNote,
    now,
    topupId
  );
  res.json({ ok: true });
});

// --- KEY RESETS ---
router.get('/key-resets', (_req, res) => {
  res.json({ key_resets: db.prepare('SELECT * FROM key_resets ORDER BY id DESC LIMIT 200').all() });
});

router.post('/key-resets/:id/update', (req, res) => {
  const id = Number(req.params.id);
  const status = ['approved', 'rejected'].includes(req.body?.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Invalid status.' });

  const adminNote = String(req.body?.admin_note || '').trim();
  const now = new Date().toISOString();
  db.prepare('UPDATE key_resets SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?').run(
    status,
    adminNote,
    now,
    id
  );
  res.json({ ok: true });
});

// --- BANNERS ---
router.get('/banners', (_req, res) => {
  res.json({ banners: db.prepare('SELECT * FROM banners ORDER BY sort_order ASC, id ASC').all() });
});

router.post('/banners', (req, res) => {
  const title = String(req.body?.title || '').trim();
  const subtitle = String(req.body?.subtitle || '').trim();
  const badgeText = String(req.body?.badge_text || '').trim();
  const imageUrl = String(req.body?.image_url || '/assets/banner-bd.jpg').trim();
  const linkUrl = String(req.body?.link_url || '').trim();
  const paymentTags = String(req.body?.payment_tags || '').trim();
  const sortOrder = Number(req.body?.sort_order || 0);
  const isActive = req.body?.is_active === false ? 0 : 1;

  if (!title || !imageUrl) {
    return res.status(400).json({ error: 'Banner title and image URL are required.' });
  }
  const r = db
    .prepare(
      `INSERT INTO banners (title, subtitle, badge_text, image_url, link_url, payment_tags, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(title, subtitle, badgeText, imageUrl, linkUrl, paymentTags, isActive, sortOrder);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

router.put('/banners/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM banners WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Banner not found.' });

  db.prepare(
    `UPDATE banners
     SET title = ?, subtitle = ?, badge_text = ?, image_url = ?, link_url = ?, payment_tags = ?, is_active = ?, sort_order = ?
     WHERE id = ?`
  ).run(
    String(req.body?.title ?? existing.title).trim(),
    String(req.body?.subtitle ?? existing.subtitle).trim(),
    String(req.body?.badge_text ?? existing.badge_text).trim(),
    String(req.body?.image_url ?? existing.image_url).trim(),
    String(req.body?.link_url ?? existing.link_url).trim(),
    String(req.body?.payment_tags ?? existing.payment_tags).trim(),
    req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active,
    Number(req.body?.sort_order ?? existing.sort_order),
    id
  );
  res.json({ ok: true });
});

router.delete('/banners/:id', (req, res) => {
  db.prepare('DELETE FROM banners WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- PAYMENT METHODS ---
router.get('/payment-methods', (_req, res) => {
  res.json({
    payment_methods: db
      .prepare('SELECT * FROM payment_methods ORDER BY sort_order ASC, id ASC')
      .all()
  });
});

router.post('/payment-methods', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const code = slugify(req.body?.code || name).replace(/-/g, '_');
  if (!name || !code) return res.status(400).json({ error: 'Method name and code required.' });

  const exists = db.prepare('SELECT id FROM payment_methods WHERE code = ?').get(code);
  if (exists) return res.status(409).json({ error: 'Payment method code already exists.' });

  const r = db
    .prepare(
      `INSERT INTO payment_methods
       (code, name, subtitle, currency_code, currency_symbol, exchange_rate, account_details, instructions, requires_trx_id, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code,
      name,
      String(req.body?.subtitle || '').trim(),
      String(req.body?.currency_code || 'USD').trim().toUpperCase(),
      String(req.body?.currency_symbol || '$').trim(),
      Math.max(0.01, Number(req.body?.exchange_rate || 1)),
      String(req.body?.account_details || '').trim(),
      String(req.body?.instructions || '').trim(),
      req.body?.requires_trx_id === false ? 0 : 1,
      req.body?.is_active === false ? 0 : 1,
      Number(req.body?.sort_order || 10)
    );
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

router.put('/payment-methods/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Payment method not found.' });

  db.prepare(
    `UPDATE payment_methods
     SET name = ?, subtitle = ?, currency_code = ?, currency_symbol = ?, exchange_rate = ?, account_details = ?, instructions = ?, requires_trx_id = ?, is_active = ?, sort_order = ?
     WHERE id = ?`
  ).run(
    String(req.body?.name ?? existing.name).trim(),
    String(req.body?.subtitle ?? existing.subtitle).trim(),
    String(req.body?.currency_code ?? existing.currency_code).trim().toUpperCase(),
    String(req.body?.currency_symbol ?? existing.currency_symbol).trim(),
    Math.max(0.01, Number(req.body?.exchange_rate ?? existing.exchange_rate)),
    String(req.body?.account_details ?? existing.account_details).trim(),
    String(req.body?.instructions ?? existing.instructions).trim(),
    req.body?.requires_trx_id !== undefined
      ? req.body.requires_trx_id
        ? 1
        : 0
      : existing.requires_trx_id,
    req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active,
    Number(req.body?.sort_order ?? existing.sort_order),
    id
  );
  res.json({ ok: true });
});

router.delete('/payment-methods/:id', (req, res) => {
  const id = Number(req.params.id);
  const pm = db.prepare('SELECT code FROM payment_methods WHERE id = ?').get(id);
  if (pm?.code === 'wallet') {
    return res.status(400).json({ error: 'Built-in Wallet Pay cannot be deleted (you may toggle it inactive instead).' });
  }
  db.prepare('DELETE FROM payment_methods WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- PROMO CODES ---
router.get('/promos', (_req, res) => {
  res.json({ promos: db.prepare('SELECT * FROM promo_codes ORDER BY id DESC').all() });
});

router.post('/promos', (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const discountType = req.body?.discount_type === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Math.max(0.01, Number(req.body?.discount_value || 0));
  const maxUses = Math.max(0, Math.floor(Number(req.body?.max_uses || 0)));
  if (!code) return res.status(400).json({ error: 'Promo code is required.' });

  const exists = db.prepare('SELECT id FROM promo_codes WHERE UPPER(code) = ?').get(code);
  if (exists) return res.status(409).json({ error: 'Promo code already exists.' });

  const r = db
    .prepare(
      `INSERT INTO promo_codes (code, discount_type, discount_value, max_uses, used_count, is_active, created_at)
       VALUES (?, ?, ?, ?, 0, 1, ?)`
    )
    .run(code, discountType, discountValue, maxUses, new Date().toISOString());
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

router.put('/promos/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM promo_codes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Promo not found.' });

  db.prepare('UPDATE promo_codes SET is_active = ? WHERE id = ?').run(
    req.body?.is_active ? 1 : 0,
    id
  );
  res.json({ ok: true });
});

router.delete('/promos/:id', (req, res) => {
  db.prepare('DELETE FROM promo_codes WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- USERS ---
router.get('/users', (_req, res) => {
  const users = db
    .prepare('SELECT id, name, email, role, wallet_balance, created_at FROM users ORDER BY id DESC')
    .all();
  res.json({ users });
});

router.post('/users/:id/adjust-wallet', (req, res) => {
  const userId = Number(req.params.id);
  const delta = Number(req.body?.amount_delta || 0);
  if (isNaN(delta) || delta === 0) {
    return res.status(400).json({ error: 'Enter a non-zero USD adjustment amount.' });
  }
  const user = db.prepare('SELECT id, wallet_balance FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const newBalance = Math.max(0, Math.round((user.wallet_balance + delta) * 100) / 100);
  db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(newBalance, userId);
  res.json({ wallet_balance: newBalance });
});

router.post('/users/:id/role', (req, res) => {
  const userId = Number(req.params.id);
  const role = req.body?.role === 'admin' ? 'admin' : 'customer';
  if (userId === req.user.id && role !== 'admin') {
    return res.status(400).json({ error: 'You cannot demote your own current admin session.' });
  }
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
  res.json({ ok: true });
});

// --- SITE SETTINGS ---
router.get('/settings', (_req, res) => {
  res.json({ settings: getSettingsObject() });
});

router.put('/settings', (req, res) => {
  const allowedKeys = [
    'store_name',
    'store_tagline',
    'logo_url',
    'telegram_url',
    'support_url',
    'youtube_url',
    'footer_copyright',
    'footer_dev_label',
    'snow_enabled',
    'music_enabled',
    'music_title',
    'terms_content',
    'privacy_content'
  ];

  const upsert = db.prepare(
    'INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  for (const key of allowedKeys) {
    if (req.body?.[key] !== undefined) {
      upsert.run(key, String(req.body[key]));
    }
  }

  // Optional admin credentials update
  if (req.body?.new_admin_email || req.body?.new_admin_password) {
    const newEmail = String(req.body?.new_admin_email || '').trim().toLowerCase();
    const newPassword = String(req.body?.new_admin_password || '');
    if (newEmail && newEmail.includes('@')) {
      const conflict = db
        .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
        .get(newEmail, req.user.id);
      if (conflict) {
        return res.status(409).json({ error: 'That email is already used by another user.' });
      }
      db.prepare('UPDATE users SET email = ? WHERE id = ?').run(newEmail, req.user.id);
    }
    if (newPassword) {
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'Admin password must be at least 6 characters.' });
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(newPassword),
        req.user.id
      );
    }
  }

  res.json({ settings: getSettingsObject() });
});

export default router;
