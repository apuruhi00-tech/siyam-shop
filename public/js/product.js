import { apiFetch, escapeHtml, mountShell, showToast } from './common.js';

let product = null;
let paymentMethods = [];
let user = null;
let selectedPkg = null;
let selectedPm = null;
let appliedPromo = null;
let quantity = 1;

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function updateSummaryUI() {
  if (!selectedPkg || !selectedPm) return;

  const subtotalUsd = round2(selectedPkg.price_usd * quantity);
  let discountUsd = 0;
  if (appliedPromo) {
    discountUsd =
      appliedPromo.discount_type === 'percent'
        ? round2((subtotalUsd * appliedPromo.discount_value) / 100)
        : round2(appliedPromo.discount_value);
    discountUsd = Math.min(subtotalUsd, Math.max(0, discountUsd));
  }
  const totalUsd = round2(Math.max(0, subtotalUsd - discountUsd));
  const totalLocal = round2(totalUsd * Number(selectedPm.exchange_rate || 1));

  document.getElementById('sumSubtotal').textContent = `$${subtotalUsd.toFixed(2)}`;
  const discRow = document.getElementById('sumDiscountRow');
  if (discountUsd > 0) {
    discRow.style.display = 'flex';
    document.getElementById('sumDiscount').textContent = `-$${discountUsd.toFixed(2)}`;
  } else {
    discRow.style.display = 'none';
  }

  document.getElementById('sumTotal').textContent = `${selectedPm.currency_symbol}${totalLocal.toFixed(2)} ${selectedPm.currency_code}`;

  const rateInfo = document.getElementById('sumRateNote');
  if (selectedPm.exchange_rate && Number(selectedPm.exchange_rate) !== 1) {
    rateInfo.style.display = 'block';
    rateInfo.textContent = `Total in USD: $${totalUsd.toFixed(2)} (Rate: ${selectedPm.currency_symbol}${selectedPm.exchange_rate} = $1)`;
  } else {
    rateInfo.style.display = 'none';
  }

  // Manual payment instructions panel
  const manualBox = document.getElementById('manualPayBox');
  if (selectedPm.requires_trx_id) {
    manualBox.style.display = 'block';
    document.getElementById('manualAccountDetails').textContent =
      selectedPm.account_details || 'Contact Admin / Support for payment account details.';
    document.getElementById('manualInstructions').textContent =
      selectedPm.instructions || 'Send the exact total shown above and enter your Transaction ID.';
    document.getElementById('manualLocalAmount').textContent = `${selectedPm.currency_symbol}${totalLocal.toFixed(2)}`;

    const trxInput = document.getElementById('trxIdInput');
    const senderInput = document.getElementById('senderInfoInput');
    if (selectedPm.code === 'india_upi') {
      trxInput.placeholder = 'e.g. 412345678901 (12-digit UTR)';
      senderInput.placeholder = 'e.g. yourname@upi';
    } else if (selectedPm.code === 'binance_pay') {
      trxInput.placeholder = 'e.g. Binance Order ID 293847561';
      senderInput.placeholder = 'e.g. Binance Nickname / Pay ID';
    } else if (selectedPm.code === 'bd_pay') {
      trxInput.placeholder = 'e.g. BKA94X21Z8';
      senderInput.placeholder = 'e.g. 017XXXXXXXX';
    } else {
      trxInput.placeholder = 'Enter Transaction ID / Reference';
      senderInput.placeholder = 'Enter sender account or note';
    }
  } else {
    manualBox.style.display = 'none';
  }
}

function renderProductPage() {
  const root = document.getElementById('productPageRoot');
  const catsHtml = (product.categories || [])
    .map(
      (c) =>
        `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:var(--surface-alt);border:1px solid var(--border);font-size:0.75rem;font-weight:700;">${escapeHtml(c.name)}</span>`
    )
    .join(' ');

  const isMaint = product.status === 'maintenance';

  root.innerHTML = `
    <div style="margin-bottom:14px;">
      <a href="/" style="font-size:0.86rem;font-weight:700;color:var(--text-muted);">&larr; Back to Store</a>
    </div>

    <div class="card pd-header-card" style="margin-bottom:18px;">
      <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.title)}" class="pd-thumb" />
      <div style="flex:1;min-width:220px;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
          ${catsHtml}
          ${isMaint ? `<span class="status-badge status-pending">MAINTENANCE</span>` : ''}
        </div>
        <h1 style="margin:0 0 6px;font-size:clamp(1.25rem,2.5vw,1.7rem);font-weight:800;text-transform:uppercase;">${escapeHtml(product.title)}</h1>
        ${product.description ? `<p style="margin:0;color:var(--text-muted);font-size:0.9rem;">${escapeHtml(product.description)}</p>` : ''}
      </div>
      ${
        product.setup_url
          ? `<a href="${escapeHtml(product.setup_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-teal">APK &amp; SET-UP VIDEO</a>`
          : ''
      }
    </div>

    <div class="pd-layout">
      <div style="display:flex;flex-direction:column;gap:18px;">
        <!-- Step 1: Packages -->
        <section class="card">
          <h2 style="margin:0 0 14px;font-size:1.05rem;font-weight:800;">
            <span class="step-badge">1</span> Select Package
          </h2>
          ${
            product.packages?.length
              ? `<div class="pkg-grid" id="pkgGrid">
                  ${product.packages
                    .map(
                      (pkg, i) => `
                      <button type="button" class="pkg-tile ${i === 0 ? 'selected' : ''}" data-pkg-id="${pkg.id}">
                        <div style="font-weight:800;font-size:0.92rem;margin-bottom:3px;">${escapeHtml(pkg.label)}</div>
                        <div class="tabular" style="font-weight:800;font-size:1.02rem;color:var(--teal);">$${Number(pkg.price_usd).toFixed(2)}</div>
                        <div style="font-size:0.72rem;color:var(--text-muted);margin-top:4px;">
                          ${
                            pkg.stock_count > 0
                              ? `${pkg.stock_count} instant key(s)`
                              : product.fulfillment_mode === 'stock_only'
                              ? 'Out of stock'
                              : 'Manual / queue'
                          }
                        </div>
                      </button>
                    `
                    )
                    .join('')}
                </div>`
              : `<div class="alert alert-error">No active packages configured for this service yet.</div>`
          }
        </section>

        <!-- Step 2: Payment Methods -->
        <section class="card">
          <h2 style="margin:0 0 14px;font-size:1.05rem;font-weight:800;">
            <span class="step-badge">2</span> Select Payment Methods
          </h2>
          <div class="pm-grid" id="pmGrid">
            ${paymentMethods
              .map(
                (pm, i) => `
                <button type="button" class="pm-tile ${i === 0 ? 'selected' : ''}" data-pm-code="${escapeHtml(pm.code)}">
                  <div style="font-weight:800;font-size:0.94rem;">${escapeHtml(pm.name)}</div>
                  <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">${escapeHtml(pm.subtitle || pm.currency_code)}</div>
                </button>
              `
              )
              .join('')}
          </div>

          <div id="manualPayBox" style="display:none;margin-top:16px;padding:15px;border-radius:14px;background:var(--surface-alt);border:1px solid var(--border);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <strong style="font-size:0.9rem;">Payment Details</strong>
              <span class="tabular" style="font-weight:800;color:var(--blue);">Pay: <span id="manualLocalAmount"></span></span>
            </div>
            <div id="manualAccountDetails" class="key-code-box" style="margin-bottom:8px;"></div>
            <p id="manualInstructions" style="margin:0 0 12px;font-size:0.82rem;color:var(--text-muted);"></p>
            <div class="form-group" style="margin-bottom:10px;">
              <label class="form-label" for="trxIdInput">Transaction ID (TrxID / UTR / Order ID) *</label>
              <input type="text" id="trxIdInput" class="form-control" placeholder="e.g. BKA94X21Z8" />
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="senderInfoInput">Sender Number / Account (Optional)</label>
              <input type="text" id="senderInfoInput" class="form-control" placeholder="e.g. 017XXXXXXXX" />
            </div>
          </div>
        </section>

        <!-- Rules & Conditions -->
        <section class="card">
          <h2 style="margin:0 0 8px;font-size:0.98rem;font-weight:800;">Rules &amp; Conditions</h2>
          <p style="margin:0;color:var(--text-muted);font-size:0.88rem;white-space:pre-line;">${escapeHtml(product.rules_text || 'Instant key delivery.')}</p>
        </section>
      </div>

      <!-- Right Checkout Summary -->
      <aside class="card" style="position:sticky;top:84px;">
        <h2 style="margin:0 0 14px;font-size:1.05rem;font-weight:800;">Order Summary</h2>

        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <span style="font-weight:700;font-size:0.9rem;">Quantity</span>
          <div class="qty-stepper">
            <button type="button" id="qtyMinus">&minus;</button>
            <input type="number" id="qtyInput" value="1" min="1" max="50" />
            <button type="button" id="qtyPlus">+</button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="promoInput">Promo Code</label>
          <div style="display:flex;gap:8px;">
            <input type="text" id="promoInput" class="form-control" placeholder="Enter Promo Code" />
            <button type="button" id="applyPromoBtn" class="btn btn-dark" style="flex-shrink:0;">Apply</button>
          </div>
          <div id="promoMsg" style="font-size:0.78rem;margin-top:5px;"></div>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;margin-top:12px;display:flex;flex-direction:column;gap:8px;font-size:0.9rem;">
          <div style="display:flex;justify-content:space-between;">
            <span style="color:var(--text-muted);">Your Account Balance</span>
            <strong class="tabular" style="color:var(--teal);">${user ? `$${Number(user.wallet_balance).toFixed(2)}` : '$0.00'}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;">
            <span style="color:var(--text-muted);">Subtotal</span>
            <strong class="tabular" id="sumSubtotal">$0.00</strong>
          </div>
          <div id="sumDiscountRow" style="display:none;justify-content:space-between;color:var(--green);">
            <span>Promo Discount</span>
            <strong class="tabular" id="sumDiscount">-$0.00</strong>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid var(--border);padding-top:10px;margin-top:4px;">
            <span style="font-weight:800;font-size:1rem;">Total Payable</span>
            <strong class="tabular" id="sumTotal" style="font-size:1.25rem;color:var(--blue);">$0.00</strong>
          </div>
          <div id="sumRateNote" style="display:none;font-size:0.76rem;color:var(--text-muted);text-align:right;"></div>
        </div>

        <div id="checkoutError" class="alert alert-error" style="display:none;margin-top:12px;"></div>

        <div style="margin-top:16px;">
          ${
            isMaint
              ? `<button type="button" class="btn btn-maint" style="width:100%;" disabled>CURRENTLY UNDER MAINTENANCE</button>`
              : !user
              ? `<a href="/login?next=${encodeURIComponent(window.location.pathname)}" class="btn btn-blue" style="width:100%;padding:13px;">Login to Buy</a>`
              : `<button type="button" id="buySubmitBtn" class="btn btn-blue" style="width:100%;padding:13px;">Complete Purchase</button>`
          }
        </div>
        ${
          user
            ? `<div style="text-align:center;margin-top:10px;"><a href="/wallet" style="font-size:0.8rem;color:var(--blue);font-weight:700;">+ Top Up Wallet Balance</a></div>`
            : ''
        }
      </aside>
    </div>
  `;

  // Bind package click
  root.querySelectorAll('#pkgGrid .pkg-tile').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('#pkgGrid .pkg-tile').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      selectedPkg = product.packages.find((p) => p.id === Number(btn.dataset.pkgId));
      updateSummaryUI();
    });
  });

  // Bind payment method click
  root.querySelectorAll('#pmGrid .pm-tile').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('#pmGrid .pm-tile').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      selectedPm = paymentMethods.find((m) => m.code === btn.dataset.pmCode);
      updateSummaryUI();
    });
  });

  // Quantity controls
  const qtyInput = document.getElementById('qtyInput');
  const setQty = (v) => {
    quantity = Math.max(1, Math.min(50, Math.floor(Number(v) || 1)));
    qtyInput.value = String(quantity);
    updateSummaryUI();
  };
  document.getElementById('qtyMinus').onclick = () => setQty(quantity - 1);
  document.getElementById('qtyPlus').onclick = () => setQty(quantity + 1);
  qtyInput.onchange = () => setQty(qtyInput.value);

  // Promo code apply
  document.getElementById('applyPromoBtn').onclick = async () => {
    const code = document.getElementById('promoInput').value.trim();
    const msgEl = document.getElementById('promoMsg');
    if (!code) {
      appliedPromo = null;
      msgEl.textContent = '';
      updateSummaryUI();
      return;
    }
    try {
      const res = await apiFetch('/api/promo/validate', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
      appliedPromo = res.promo;
      msgEl.style.color = 'var(--green)';
      msgEl.textContent = `Applied ${res.promo.code} (${
        res.promo.discount_type === 'percent'
          ? `${res.promo.discount_value}% off`
          : `$${res.promo.discount_value} off`
      })`;
      updateSummaryUI();
    } catch (err) {
      appliedPromo = null;
      msgEl.style.color = 'var(--red)';
      msgEl.textContent = err.message;
      updateSummaryUI();
    }
  };

  // Checkout submit
  document.getElementById('buySubmitBtn')?.addEventListener('click', async () => {
    const errEl = document.getElementById('checkoutError');
    errEl.style.display = 'none';
    if (!selectedPkg || !selectedPm) return;

    const btn = document.getElementById('buySubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Processing...';

    try {
      const payload = {
        product_id: product.id,
        package_id: selectedPkg.id,
        quantity,
        payment_method_code: selectedPm.code,
        promo_code: appliedPromo?.code || '',
        trx_id: document.getElementById('trxIdInput')?.value.trim() || '',
        sender_info: document.getElementById('senderInfoInput')?.value.trim() || ''
      };
      const res = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      const order = res.order;
      let keys = [];
      try {
        keys = JSON.parse(order.delivered_keys || '[]');
      } catch {
        keys = [];
      }

      const modal = document.getElementById('orderResultModal');
      document.getElementById('orderResultTitle').textContent =
        order.status === 'completed' ? 'Purchase Completed — Keys Delivered!' : 'Order Submitted (Pending Verification)';
      document.getElementById('orderResultBody').innerHTML = `
        <div class="alert ${order.status === 'completed' ? 'alert-success' : 'alert-info'}">
          Order <strong>${escapeHtml(order.order_code)}</strong> &mdash; ${escapeHtml(order.product_title)} (${escapeHtml(order.package_label)} &times; ${order.quantity})
        </div>
        ${
          keys.length
            ? `<div style="font-weight:700;font-size:0.86rem;margin-bottom:8px;">Your Delivered License Key(s):</div>
               <div style="display:flex;flex-direction:column;gap:8px;">
                 ${keys
                   .map(
                     (k) => `<div class="key-code-box">
                       <span>${escapeHtml(k)}</span>
                       <button type="button" class="btn btn-dark btn-sm copy-key-btn" data-key="${escapeHtml(k)}">Copy</button>
                     </div>`
                   )
                   .join('')}
               </div>`
            : `<p style="margin:0;font-size:0.9rem;color:var(--text-muted);">Your payment reference has been submitted. As soon as the admin approves your payment, your keys will appear in <strong>Account &rarr; My Orders</strong>.</p>`
        }
      `;
      modal.classList.add('open');
      modal.querySelectorAll('.copy-key-btn').forEach((cbtn) => {
        cbtn.onclick = () => {
          navigator.clipboard?.writeText(cbtn.dataset.key);
          showToast('Key copied to clipboard!');
        };
      });
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Complete Purchase';
    }
  });

  updateSummaryUI();
}

async function init() {
  const me = await mountShell({ activeNav: 'home' });
  user = me.user;

  const slug = window.location.pathname.replace(/^\/product\//, '').replace(/\/+$/, '');
  try {
    const data = await apiFetch(`/api/products/${encodeURIComponent(slug)}`);
    product = data.product;
    paymentMethods = data.payment_methods || [];
    selectedPkg = product.packages?.[0] || null;
    selectedPm = paymentMethods[0] || null;
    document.title = `${product.title} — ${data.settings?.store_name || 'SIYAM SHOP'}`;
    renderProductPage();
  } catch (err) {
    document.getElementById('productPageRoot').innerHTML = `
      <div class="empty-state">
        <h2 style="margin:0 0 8px;color:var(--text);">Service Not Found</h2>
        <p>${escapeHtml(err.message)}</p>
        <a href="/" class="btn btn-blue">Back to Home</a>
      </div>
    `;
  }

  const modal = document.getElementById('orderResultModal');
  document.getElementById('orderResultClose').onclick = () => {
    modal.classList.remove('open');
    window.location.reload();
  };
  document.getElementById('orderResultOk').onclick = () => {
    modal.classList.remove('open');
    window.location.reload();
  };
}

init();
