import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const dbPath = path.join(dataDir, 'siyam_shop.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, original] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const originalBuf = Buffer.from(original, 'hex');
  if (derived.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derived, originalBuf);
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `item-${Date.now()}`;
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      wallet_balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      icon TEXT NOT NULL DEFAULT 'grid',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '/assets/prod-1.jpg',
      setup_url TEXT NOT NULL DEFAULT '',
      setup_notes TEXT NOT NULL DEFAULT '',
      rules_text TEXT NOT NULL DEFAULT 'Instant key delivery.',
      status TEXT NOT NULL DEFAULT 'active',
      is_sample INTEGER NOT NULL DEFAULT 0,
      fulfillment_mode TEXT NOT NULL DEFAULT 'auto_or_manual',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_categories (
      product_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      PRIMARY KEY (product_id, category_id),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      price_usd REAL NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS license_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      package_id INTEGER NOT NULL,
      key_value TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'available',
      order_id INTEGER,
      created_at TEXT NOT NULL,
      sold_at TEXT,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      badge_text TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL,
      link_url TEXT NOT NULL DEFAULT '',
      payment_tags TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      currency_code TEXT NOT NULL DEFAULT 'USD',
      currency_symbol TEXT NOT NULL DEFAULT '$',
      exchange_rate REAL NOT NULL DEFAULT 1,
      account_details TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      requires_trx_id INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS promo_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      discount_type TEXT NOT NULL DEFAULT 'percent',
      discount_value REAL NOT NULL,
      max_uses INTEGER NOT NULL DEFAULT 0,
      used_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      product_title TEXT NOT NULL,
      package_id INTEGER NOT NULL,
      package_label TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price_usd REAL NOT NULL,
      discount_usd REAL NOT NULL DEFAULT 0,
      total_usd REAL NOT NULL,
      promo_code TEXT NOT NULL DEFAULT '',
      payment_method_code TEXT NOT NULL,
      payment_method_name TEXT NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'USD',
      currency_symbol TEXT NOT NULL DEFAULT '$',
      total_local REAL NOT NULL,
      trx_id TEXT NOT NULL DEFAULT '',
      sender_info TEXT NOT NULL DEFAULT '',
      delivered_keys TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallet_topups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT NOT NULL,
      amount_usd REAL NOT NULL,
      payment_method_code TEXT NOT NULL,
      payment_method_name TEXT NOT NULL,
      currency_symbol TEXT NOT NULL DEFAULT '$',
      amount_local REAL NOT NULL,
      trx_id TEXT NOT NULL,
      sender_info TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS key_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT NOT NULL,
      order_code TEXT NOT NULL DEFAULT '',
      license_key TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

export function seedDefaults() {
  const now = new Date().toISOString();

  // Default site settings
  const defaultSettings = {
    store_name: 'SIYAM SHOP',
    store_tagline: 'Instant Digital Keys, Panels & Certificates',
    logo_url: '/assets/logo.jpg',
    telegram_url: 'https://t.me/siyamshop_official',
    support_url: 'https://t.me/siyamshop_support',
    youtube_url: 'https://youtube.com',
    footer_copyright: '© 2026 SIYAM SHOP. All Rights Reserved.',
    footer_dev_label: 'Developed by SIYAM SHOP',
    snow_enabled: 'true',
    music_enabled: 'true',
    music_title: 'Midnight Chill — Ambient Synth (Loop)',
    terms_content:
      '1. All digital licenses and certificates are delivered instantly when stock is available or promptly after manual payment verification.\n2. Wallet top-ups require a valid Transaction ID (TrxID / UTR). Fraudulent or duplicate transaction IDs will result in account suspension.\n3. Key resets are processed according to each product license policy. Submit a request via the Reset Key page.',
    privacy_content:
      'SIYAM SHOP respects your privacy. We only collect your name, email address, and order/payment transaction references required to deliver your digital products and support your account.'
  };

  const upsertSetting = db.prepare(
    'INSERT OR IGNORE INTO site_settings (key, value) VALUES (?, ?)'
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }

  // Ensure default admin account exists
  const adminCount = db
    .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'")
    .get().c;
  if (adminCount === 0) {
    db.prepare(
      `INSERT INTO users (name, email, password_hash, role, wallet_balance, created_at)
       VALUES (?, ?, ?, 'admin', ?, ?)`
    ).run('Siyam Admin', 'admin@siyamshop.local', hashPassword('Admin@1234'), 50.0, now);
  }

  // Ensure a sample customer account exists for easy demo testing
  const customerCount = db
    .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'customer'")
    .get().c;
  if (customerCount === 0) {
    db.prepare(
      `INSERT INTO users (name, email, password_hash, role, wallet_balance, created_at)
       VALUES (?, ?, ?, 'customer', ?, ?)`
    ).run('Demo Customer', 'user@siyamshop.local', hashPassword('User@1234'), 12.5, now);
  }

  // Seed categories if empty
  const catCount = db.prepare('SELECT COUNT(*) as c FROM categories').get().c;
  if (catCount === 0) {
    const cats = [
      { name: 'NON ROOT', slug: 'non-root', icon: 'smartphone', sort_order: 1 },
      { name: 'ROOT', slug: 'root', icon: 'cpu', sort_order: 2 },
      { name: 'IPHONE', slug: 'iphone', icon: 'apple', sort_order: 3 },
      { name: 'PC', slug: 'pc', icon: 'monitor', sort_order: 4 },
      { name: 'OTHER', slug: 'other', icon: 'sparkles', sort_order: 5 }
    ];
    const insCat = db.prepare(
      'INSERT INTO categories (name, slug, icon, sort_order, is_active) VALUES (?, ?, ?, ?, 1)'
    );
    for (const c of cats) {
      insCat.run(c.name, c.slug, c.icon, c.sort_order);
    }
  }

  // Seed payment methods if empty
  const pmCount = db.prepare('SELECT COUNT(*) as c FROM payment_methods').get().c;
  if (pmCount === 0) {
    const methods = [
      {
        code: 'wallet',
        name: 'Wallet Pay',
        subtitle: 'Instant payment via account balance',
        currency_code: 'USD',
        currency_symbol: '$',
        exchange_rate: 1,
        account_details: 'Uses your SIYAM SHOP Wallet Balance',
        instructions: 'Ensure you have enough Wallet Balance. Orders paid by wallet deliver keys immediately.',
        requires_trx_id: 0,
        sort_order: 1
      },
      {
        code: 'bd_pay',
        name: 'Bangladesh Payment',
        subtitle: 'bKash & Nagad Personal',
        currency_code: 'BDT',
        currency_symbol: '৳',
        exchange_rate: 125,
        account_details: 'bKash Personal: 01700-000000 | Nagad Personal: 01800-000000',
        instructions: 'Send Money the exact BDT amount shown below to our bKash or Nagad number, then enter your Transaction ID (TrxID).',
        requires_trx_id: 1,
        sort_order: 2
      },
      {
        code: 'binance_pay',
        name: 'Binance Pay',
        subtitle: 'USDT / Crypto Instant',
        currency_code: 'USD',
        currency_symbol: '$',
        exchange_rate: 1,
        account_details: 'Binance Pay ID: 123456789 (SIYAM SHOP)',
        instructions: 'Send exact USDT amount via Binance Pay and submit your Binance Order ID.',
        requires_trx_id: 1,
        sort_order: 3
      },
      {
        code: 'india_upi',
        name: 'India / UPI',
        subtitle: 'GPay, PhonePe, Paytm, UPI',
        currency_code: 'INR',
        currency_symbol: '₹',
        exchange_rate: 100,
        account_details: 'UPI ID: siyamshop@upi',
        instructions: 'Pay the converted INR amount via any UPI app and submit your 12-digit UTR / Reference number.',
        requires_trx_id: 1,
        sort_order: 4
      }
    ];
    const insPm = db.prepare(
      `INSERT INTO payment_methods
       (code, name, subtitle, currency_code, currency_symbol, exchange_rate, account_details, instructions, requires_trx_id, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    for (const m of methods) {
      insPm.run(
        m.code,
        m.name,
        m.subtitle,
        m.currency_code,
        m.currency_symbol,
        m.exchange_rate,
        m.account_details,
        m.instructions,
        m.requires_trx_id,
        m.sort_order
      );
    }
  }

  // Seed banners if empty
  const bannerCount = db.prepare('SELECT COUNT(*) as c FROM banners').get().c;
  if (bannerCount === 0) {
    const insBanner = db.prepare(
      `INSERT INTO banners (title, subtitle, badge_text, image_url, link_url, payment_tags, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    );
    insBanner.run(
      'HOW TO BUY FROM SIYAM SHOP',
      'বাংলাদেশ থেকে সহজেই সার্ভিস কিনুন — bKash ও Nagad সাপোর্ট',
      'BANGLADESH PAYMENT METHODS',
      '/assets/banner-bd.jpg',
      '/wallet',
      'bKash,Nagad,Rocket',
      1
    );
    insBanner.run(
      'INSTANT KEY DELIVERY & GLOBAL PAY',
      'Instant automated wallet checkout, UPI & Binance Pay supported 24/7',
      'GLOBAL & INDIA PAYMENT METHODS',
      '/assets/banner-global.jpg',
      '/wallet',
      'UPI,G Pay,PhonePe,Paytm,Binance Pay',
      2
    );
  }

  // Seed promo codes if empty
  const promoCount = db.prepare('SELECT COUNT(*) as c FROM promo_codes').get().c;
  if (promoCount === 0) {
    db.prepare(
      `INSERT INTO promo_codes (code, discount_type, discount_value, max_uses, used_count, is_active, created_at)
       VALUES (?, ?, ?, ?, 0, 1, ?)`
    ).run('SIYAM10', 'percent', 10, 500, now);
  }

  // Seed clean editable sample products if no products exist yet AND no flag saying samples were cleared
  const sampleCleared = db
    .prepare("SELECT value FROM site_settings WHERE key = 'samples_cleared'")
    .get();
  const prodCount = db.prepare('SELECT COUNT(*) as c FROM products').get().c;

  if (prodCount === 0 && !sampleCleared) {
    const catRows = db.prepare('SELECT id, slug FROM categories').all();
    const catBySlug = Object.fromEntries(catRows.map((c) => [c.slug, c.id]));

    const sampleProducts = [
      {
        title: 'Siyam Utility Panel - Non Root',
        slug: 'siyam-utility-panel-non-root',
        description:
          'Sample digital service card (editable or removable from the Admin Panel). Supports instant license key delivery across multiple durations.',
        image_url: '/assets/prod-1.jpg',
        setup_url: 'https://t.me/siyamshop_official',
        setup_notes: '1. Download the setup package.\n2. Open the installer and enter your license key from Account > Orders.\n3. Contact support on Telegram if you need help.',
        status: 'active',
        categories: ['non-root', 'root'],
        packages: [
          { label: '6 Hours', price_usd: 0.15 },
          { label: '1 Day', price_usd: 0.35 },
          { label: '3 Days', price_usd: 0.75 },
          { label: '7 Days', price_usd: 1.2 },
          { label: '30 Days', price_usd: 2.5 }
        ]
      },
      {
        title: 'Titan Core Pro - Root Edition',
        slug: 'titan-core-pro-root',
        description:
          'Sample rooted device license package. Customize name, price, packages, and keys anytime in Admin Panel.',
        image_url: '/assets/prod-2.jpg',
        setup_url: 'https://t.me/siyamshop_official',
        setup_notes: 'Install module and activate using your purchased license key.',
        status: 'active',
        categories: ['root'],
        packages: [
          { label: '1 Day', price_usd: 0.6 },
          { label: '7 Days', price_usd: 1.8 },
          { label: '30 Days', price_usd: 4.0 }
        ]
      },
      {
        title: 'iOS Esign Developer Certificate',
        slug: 'ios-esign-certificate',
        description:
          'Sample annual iOS signing certificate service. Add your own UDID/cert packages or keys in Admin Panel.',
        image_url: '/assets/prod-3.jpg',
        setup_url: 'https://t.me/siyamshop_official',
        setup_notes: 'Submit your UDID or use the instant delivered certificate bundle.',
        status: 'active',
        categories: ['iphone'],
        packages: [
          { label: '1 Month', price_usd: 1.5 },
          { label: '1 Year', price_usd: 4.0 }
        ]
      },
      {
        title: 'Hyper Cloud Proxy Tunnel',
        slug: 'hyper-cloud-proxy-tunnel',
        description:
          'Sample low-latency network proxy license for Android & iOS. Replace with your own service in Admin Panel.',
        image_url: '/assets/prod-4.jpg',
        setup_url: 'https://t.me/siyamshop_official',
        setup_notes: 'Import configuration profile and paste your token.',
        status: 'active',
        categories: ['non-root', 'iphone'],
        packages: [
          { label: '1 Day', price_usd: 0.25 },
          { label: '7 Days', price_usd: 1.0 },
          { label: '30 Days', price_usd: 2.2 }
        ]
      },
      {
        title: 'Aero PC Performance Suite',
        slug: 'aero-pc-performance-suite',
        description:
          'Sample desktop utility & latency optimizer subscription. Edit or remove freely in Admin Panel.',
        image_url: '/assets/prod-5.jpg',
        setup_url: 'https://t.me/siyamshop_official',
        setup_notes: 'Run Windows launcher as administrator and activate license.',
        status: 'active',
        categories: ['pc'],
        packages: [
          { label: '7 Days', price_usd: 1.0 },
          { label: '30 Days', price_usd: 2.8 }
        ]
      },
      {
        title: 'Cloud Automation Bot Pass',
        slug: 'cloud-automation-bot-pass',
        description:
          'Sample bot & utility access pass currently demonstrating Maintenance badge mode.',
        image_url: '/assets/prod-6.jpg',
        setup_url: 'https://t.me/siyamshop_official',
        setup_notes: 'Connect bot token in dashboard after purchase.',
        status: 'maintenance',
        categories: ['other'],
        packages: [
          { label: '7 Days', price_usd: 1.2 },
          { label: '30 Days', price_usd: 3.0 }
        ]
      }
    ];

    const insProd = db.prepare(
      `INSERT INTO products (title, slug, description, image_url, setup_url, setup_notes, rules_text, status, is_sample, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'Instant key delivery.', ?, 1, ?, ?)`
    );
    const insProdCat = db.prepare(
      'INSERT OR IGNORE INTO product_categories (product_id, category_id) VALUES (?, ?)'
    );
    const insPkg = db.prepare(
      'INSERT INTO packages (product_id, label, price_usd, is_active, sort_order) VALUES (?, ?, ?, 1, ?)'
    );
    const insKey = db.prepare(
      `INSERT INTO license_keys (product_id, package_id, key_value, status, created_at)
       VALUES (?, ?, ?, 'available', ?)`
    );

    sampleProducts.forEach((p, idx) => {
      const prodRes = insProd.run(
        p.title,
        p.slug,
        p.description,
        p.image_url,
        p.setup_url,
        p.setup_notes,
        p.status,
        idx + 1,
        now
      );
      const productId = Number(prodRes.lastInsertRowid);

      for (const cSlug of p.categories) {
        if (catBySlug[cSlug]) {
          insProdCat.run(productId, catBySlug[cSlug]);
        }
      }

      p.packages.forEach((pkg, pIdx) => {
        const pkgRes = insPkg.run(productId, pkg.label, pkg.price_usd, pIdx + 1);
        const packageId = Number(pkgRes.lastInsertRowid);
        // Seed 3 sample demo license keys per package so instant wallet checkout works out of the box
        for (let k = 1; k <= 3; k++) {
          const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
          insKey.run(productId, packageId, `SIYAM-${productId}P${packageId}-${rand}`, now);
        }
      });
    });

    // Seed 5 initial sample completed orders for the LIVE Recent Orders feed
    const customer = db.prepare("SELECT id, name, email FROM users WHERE role = 'customer' LIMIT 1").get();
    if (customer) {
      const firstProducts = db.prepare('SELECT id, title FROM products LIMIT 5').all();
      const sampleOrderNames = [
        'Arif Hasan',
        'Rafiul Islam',
        'Tanvir Ahmed',
        'Nayeem Khan',
        'Sajid Rahman'
      ];
      const insOrd = db.prepare(
        `INSERT INTO orders
         (order_code, user_id, customer_name, customer_email, product_id, product_title, package_id, package_label, quantity, unit_price_usd, discount_usd, total_usd, promo_code, payment_method_code, payment_method_name, currency_code, currency_symbol, total_local, trx_id, delivered_keys, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, '', 'wallet', 'Wallet Pay', 'USD', '$', ?, '', ?, 'completed', ?, ?)`
      );
      firstProducts.forEach((fp, i) => {
        const pkg = db.prepare('SELECT id, label, price_usd FROM packages WHERE product_id = ? LIMIT 1').get(fp.id);
        if (!pkg) return;
        const ts = new Date(Date.now() - (i + 1) * 18 * 60000).toISOString();
        insOrd.run(
          `SS-100${i + 1}`,
          customer.id,
          sampleOrderNames[i] || 'Customer',
          customer.email,
          fp.id,
          fp.title,
          pkg.id,
          pkg.label,
          pkg.price_usd,
          pkg.price_usd,
          pkg.price_usd,
          JSON.stringify([`SIYAM-SAMPLE-KEY-100${i + 1}`]),
          ts,
          ts
        );
      });
    }
  }
}

export function getSettingsObject() {
  const rows = db.prepare('SELECT key, value FROM site_settings').all();
  const obj = {};
  for (const r of rows) {
    obj[r.key] = r.value;
  }
  return obj;
}

initSchema();
seedDefaults();
