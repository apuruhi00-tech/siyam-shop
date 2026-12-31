import express from 'express';
import crypto from 'node:crypto';
import { db, hashPassword, verifyPassword } from '../db.js';
import { requireAuth } from '../auth.js';

const router = express.Router();
router.use(requireAuth);

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

router.post('/orders', (req, res) => {
  const productId = Number(req.body?.product_id);
  const packageId = Number(req.body?.package_id);
  const quantity = Math.max(1, Math.min(50, Math.floor(Number(req.body?.quantity || 1))));
  const paymentMethodCode = String(req.body?.payment_method_code || '').trim();
  const promoCodeInput = String(req.body?.promo_code || '').trim().toUpperCase();
  const trxId = String(req.body?.trx_id || '').trim();
  const senderInfo = String(req.body?.sender_info || '').trim();

  if (!productId || !packageId || !paymentMethodCode) {
    return res.status(400).json({ error: 'Product, package, and payment method are required.' });
  }

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product || product.status === 'hidden') {
    return res.status(404).json({ error: 'Product not found.' });
  }
  if (product.status === 'maintenance') {
    return res.status(400).json({ error: 'This product is currently under maintenance.' });
  }

  const pkg = db
    .prepare('SELECT * FROM packages WHERE id = ? AND product_id = ? AND is_active = 1')
    .get(packageId, productId);
  if (!pkg) {
    return res.status(404).json({ error: 'Selected package not found or inactive.' });
  }

  const pm = db
    .prepare('SELECT * FROM payment_methods WHERE code = ? AND is_active = 1')
    .get(paymentMethodCode);
  if (!pm) {
    return res.status(404).json({ error: 'Selected payment method is unavailable.' });
  }

  if (pm.requires_trx_id && !trxId) {
    return res.status(400).json({
      error: `Please provide your Transaction ID (TrxID / UTR) for ${pm.name}.`
    });
  }

  const subtotalUsd = round2(pkg.price_usd * quantity);
  let discountUsd = 0;
  let appliedPromo = null;

  if (promoCodeInput) {
    const promo = db
      .prepare('SELECT * FROM promo_codes WHERE UPPER(code) = ? AND is_active = 1')
      .get(promoCodeInput);
    if (!promo) {
      return res.status(400).json({ error: 'Invalid or inactive promo code.' });
    }
    if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) {
      return res.status(400).json({ error: 'Promo code usage limit reached.' });
    }
    if (promo.discount_type === 'percent') {
      discountUsd = round2((subtotalUsd * promo.discount_value) / 100);
    } else {
      discountUsd = round2(promo.discount_value);
    }
    discountUsd = Math.min(subtotalUsd, Math.max(0, discountUsd));
    appliedPromo = promo;
  }

  const totalUsd = round2(Math.max(0, subtotalUsd - discountUsd));
  const totalLocal = round2(totalUsd * pm.exchange_rate);
  const now = new Date().toISOString();
  const orderCode = `SS-${crypto.randomInt(10000, 99999)}`;

  try {
    db.exec('BEGIN IMMEDIATE');

    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!freshUser) {
      db.exec('ROLLBACK');
      return res.status(401).json({ error: 'User account not found.' });
    }

    let orderStatus = 'pending';
    let deliveredKeys = [];

    if (pm.code === 'wallet') {
      if (freshUser.wallet_balance < totalUsd) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: `Insufficient wallet balance ($${freshUser.wallet_balance.toFixed(2)}). Please top up your wallet or use another payment method.`
        });
      }

      const availableKeys = db
        .prepare(
          `SELECT id, key_value FROM license_keys
           WHERE product_id = ? AND package_id = ? AND status = 'available'
           ORDER BY id ASC
           LIMIT ?`
        )
        .all(productId, packageId, quantity);

      if (product.fulfillment_mode === 'stock_only' && availableKeys.length < quantity) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: `Insufficient key stock (${availableKeys.length} available).`
        });
      }

      // Deduct wallet balance
      db.prepare('UPDATE users SET wallet_balance = ROUND(wallet_balance - ?, 2) WHERE id = ?').run(
        totalUsd,
        freshUser.id
      );

      if (availableKeys.length >= quantity && product.fulfillment_mode !== 'manual') {
        orderStatus = 'completed';
        deliveredKeys = availableKeys.map((k) => k.key_value);
      } else {
        // Paid from wallet; queued for admin manual fulfillment if keys are empty
        orderStatus = 'pending';
      }

      const insOrd = db.prepare(
        `INSERT INTO orders
         (order_code, user_id, customer_name, customer_email, product_id, product_title, package_id, package_label, quantity, unit_price_usd, discount_usd, total_usd, promo_code, payment_method_code, payment_method_name, currency_code, currency_symbol, total_local, trx_id, sender_info, delivered_keys, status, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)`
      );
      const ordRes = insOrd.run(
        orderCode,
        freshUser.id,
        freshUser.name,
        freshUser.email,
        product.id,
        product.title,
        pkg.id,
        pkg.label,
        quantity,
        pkg.price_usd,
        discountUsd,
        totalUsd,
        appliedPromo ? appliedPromo.code : '',
        pm.code,
        pm.name,
        pm.currency_code,
        pm.currency_symbol,
        totalLocal,
        senderInfo,
        JSON.stringify(deliveredKeys),
        orderStatus,
        orderStatus === 'pending' ? 'Paid via wallet; awaiting key fulfillment.' : '',
        now,
        now
      );
      const orderId = Number(ordRes.lastInsertRowid);

      if (orderStatus === 'completed') {
        const markSold = db.prepare(
          "UPDATE license_keys SET status = 'sold', order_id = ?, sold_at = ? WHERE id = ?"
        );
        for (const k of availableKeys) {
          markSold.run(orderId, now, k.id);
        }
      }

      if (appliedPromo) {
        db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ?').run(
          appliedPromo.id
        );
      }

      db.exec('COMMIT');
      const createdOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      const updatedUser = db
        .prepare('SELECT id, name, email, role, wallet_balance FROM users WHERE id = ?')
        .get(freshUser.id);
      return res.status(201).json({ order: createdOrder, user: updatedUser });
    }

    // Manual payment gateway (bKash/Nagad, UPI, Binance Pay, etc.)
    const ordRes = db
      .prepare(
        `INSERT INTO orders
         (order_code, user_id, customer_name, customer_email, product_id, product_title, package_id, package_label, quantity, unit_price_usd, discount_usd, total_usd, promo_code, payment_method_code, payment_method_name, currency_code, currency_symbol, total_local, trx_id, sender_info, delivered_keys, status, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'pending', 'Awaiting admin payment verification.', ?, ?)`
      )
      .run(
        orderCode,
        freshUser.id,
        freshUser.name,
        freshUser.email,
        product.id,
        product.title,
        pkg.id,
        pkg.label,
        quantity,
        pkg.price_usd,
        discountUsd,
        totalUsd,
        appliedPromo ? appliedPromo.code : '',
        pm.code,
        pm.name,
        pm.currency_code,
        pm.currency_symbol,
        totalLocal,
        trxId,
        senderInfo,
        now,
        now
      );

    if (appliedPromo) {
      db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ?').run(
        appliedPromo.id
      );
    }

    db.exec('COMMIT');
    const createdOrder = db
      .prepare('SELECT * FROM orders WHERE id = ?')
      .get(Number(ordRes.lastInsertRowid));
    res.status(201).json({ order: createdOrder });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    res.status(500).json({ error: err.message || 'Could not process order.' });
  }
});

router.get('/user/orders', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC')
    .all(req.user.id);
  const orders = rows.map((r) => {
    let keys = [];
    try {
      keys = JSON.parse(r.delivered_keys || '[]');
    } catch {
      keys = [];
    }
    return { ...r, delivered_keys_list: keys };
  });
  res.json({ orders });
});

router.post('/wallet/topup', (req, res) => {
  const amountUsd = round2(Number(req.body?.amount_usd || 0));
  const paymentMethodCode = String(req.body?.payment_method_code || '').trim();
  const trxId = String(req.body?.trx_id || '').trim();
  const senderInfo = String(req.body?.sender_info || '').trim();

  if (isNaN(amountUsd) || amountUsd < 0.5 || amountUsd > 5000) {
    return res.status(400).json({ error: 'Top-up amount must be between $0.50 and $5,000.00.' });
  }
  const pm = db
    .prepare("SELECT * FROM payment_methods WHERE code = ? AND is_active = 1 AND code != 'wallet'")
    .get(paymentMethodCode);
  if (!pm) {
    return res.status(404).json({ error: 'Selected payment method is invalid.' });
  }
  if (!trxId) {
    return res.status(400).json({ error: 'Transaction ID (TrxID / UTR) is required.' });
  }

  const amountLocal = round2(amountUsd * pm.exchange_rate);
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO wallet_topups
       (user_id, user_name, user_email, amount_usd, payment_method_code, payment_method_name, currency_symbol, amount_local, trx_id, sender_info, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .run(
      req.user.id,
      req.user.name,
      req.user.email,
      amountUsd,
      pm.code,
      pm.name,
      pm.currency_symbol,
      amountLocal,
      trxId,
      senderInfo,
      now,
      now
    );

  const topup = db
    .prepare('SELECT * FROM wallet_topups WHERE id = ?')
    .get(Number(result.lastInsertRowid));
  res.status(201).json({ topup });
});

router.get('/user/topups', (req, res) => {
  const topups = db
    .prepare('SELECT * FROM wallet_topups WHERE user_id = ? ORDER BY id DESC')
    .all(req.user.id);
  res.json({ topups });
});

router.post('/key-resets', (req, res) => {
  const orderCode = String(req.body?.order_code || '').trim();
  const licenseKey = String(req.body?.license_key || '').trim();
  const reason = String(req.body?.reason || '').trim();

  if (!licenseKey) {
    return res.status(400).json({ error: 'Please provide the license key to reset.' });
  }
  if (!reason || reason.length < 4) {
    return res.status(400).json({ error: 'Please provide a brief reason for the reset request.' });
  }

  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO key_resets
       (user_id, user_name, user_email, order_code, license_key, reason, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .run(req.user.id, req.user.name, req.user.email, orderCode, licenseKey, reason, now, now);

  const row = db
    .prepare('SELECT * FROM key_resets WHERE id = ?')
    .get(Number(result.lastInsertRowid));
  res.status(201).json({ key_reset: row });
});

router.get('/user/key-resets', (req, res) => {
  const resets = db
    .prepare('SELECT * FROM key_resets WHERE user_id = ? ORDER BY id DESC')
    .all(req.user.id);
  res.json({ key_resets: resets });
});

router.post('/user/profile', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!userRow) return res.status(404).json({ error: 'User not found.' });

  if (name && name.length >= 2) {
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id);
  }

  if (newPassword) {
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    if (!verifyPassword(currentPassword, userRow.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      req.user.id
    );
  }

  const updated = db
    .prepare('SELECT id, name, email, role, wallet_balance, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  res.json({ user: updated });
});

export default router;
