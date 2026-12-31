# SIYAM SHOP

Full-stack digital storefront and admin management platform built with Node.js, Express, and SQLite (`node:sqlite`).

## Features
- **Storefront**: Floating pill navbar, hero banner carousel, category filter tabs, live search, product grid with `FILE & SETUP` modal & `MAINTENANCE` badge support, live Recent Orders feed, Day/Dark mode toggle, snowfall effect, floating music player, and support link.
- **2-Step Checkout**: Duration packages, dynamic multi-currency conversion (`USD`, `BDT ৳`, `INR ₹`), promo code engine, instant Wallet Pay key delivery, and manual TrxID submission (`bKash`, `Nagad`, `India / UPI`, `Binance Pay`).
- **Customer Portal**: Registration/login, wallet top-up requests, delivered license keys with one-click copy, key reset requests, and profile management.
- **Admin Panel (`/admin`)**: Full CRUD for services/products (with image upload), categories, bulk license key inventory, order & wallet top-up verification/approval, hero banners, payment methods & exchange rates, promo codes, key resets, users, and store settings (including 1-click **Clear Sample Services**).

## Quick Start (Node.js 22+)
```bash
npm install
npm start
```
Then open `http://localhost:3000`.

### Default Seeded Accounts
- **Admin (`/admin`)**: `admin@siyamshop.local` / `Admin@1234` *(change in Admin Panel → Store Settings)*
- **Demo Customer**: `user@siyamshop.local` / `User@1234`
