import { apiFetch, escapeHtml, mountShell, showToast } from './common.js';

let activeTab = 'overview';
let cache = {
  overview: null,
  products: [],
  categories: [],
  keys: [],
  orders: [],
  topups: [],
  banners: [],
  payment_methods: [],
  promos: [],
  key_resets: [],
  users: [],
  settings: {}
};

function openModal(title, htmlContent) {
  const modal = document.getElementById('adminModal');
  document.getElementById('adminModalTitle').textContent = title;
  const body = document.getElementById('adminModalBody');
  body.innerHTML = htmlContent;
  modal.classList.add('open');
  return body;
}

function closeModal() {
  document.getElementById('adminModal').classList.remove('open');
}

async function uploadImageFile(file) {
  const fd = new FormData();
  fd.append('image', file);
  const res = await apiFetch('/api/admin/upload', { method: 'POST', body: fd });
  return res.url;
}

async function refreshTabData(tab) {
  if (tab === 'overview') {
    cache.overview = await apiFetch('/api/admin/overview');
  } else if (tab === 'products') {
    const [p, c] = await Promise.all([
      apiFetch('/api/admin/products'),
      apiFetch('/api/admin/categories')
    ]);
    cache.products = p.products;
    cache.categories = c.categories;
  } else if (tab === 'categories') {
    cache.categories = (await apiFetch('/api/admin/categories')).categories;
  } else if (tab === 'keys') {
    const [p, k] = await Promise.all([
      apiFetch('/api/admin/products'),
      apiFetch('/api/admin/keys')
    ]);
    cache.products = p.products;
    cache.keys = k.keys;
  } else if (tab === 'orders') {
    cache.orders = (await apiFetch('/api/admin/orders')).orders;
  } else if (tab === 'topups') {
    cache.topups = (await apiFetch('/api/admin/topups')).topups;
  } else if (tab === 'banners') {
    cache.banners = (await apiFetch('/api/admin/banners')).banners;
  } else if (tab === 'payments') {
    const [pm, pr] = await Promise.all([
      apiFetch('/api/admin/payment-methods'),
      apiFetch('/api/admin/promos')
    ]);
    cache.payment_methods = pm.payment_methods;
    cache.promos = pr.promos;
  } else if (tab === 'resets_users') {
    const [kr, u] = await Promise.all([
      apiFetch('/api/admin/key-resets'),
      apiFetch('/api/admin/users')
    ]);
    cache.key_resets = kr.key_resets;
    cache.users = u.users;
  } else if (tab === 'settings') {
    cache.settings = (await apiFetch('/api/admin/settings')).settings;
  }
}

async function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.admin-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  const content = document.getElementById('adminTabContent');
  content.innerHTML = `<div class="card" style="text-align:center;padding:30px;">Loading...</div>`;
  try {
    await refreshTabData(tab);
    renderActiveTab();
  } catch (err) {
    content.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

function renderActiveTab() {
  const el = document.getElementById('adminTabContent');
  if (activeTab === 'overview') renderOverview(el);
  else if (activeTab === 'products') renderProducts(el);
  else if (activeTab === 'categories') renderCategories(el);
  else if (activeTab === 'keys') renderKeys(el);
  else if (activeTab === 'orders') renderOrders(el);
  else if (activeTab === 'topups') renderTopups(el);
  else if (activeTab === 'banners') renderBanners(el);
  else if (activeTab === 'payments') renderPaymentsPromos(el);
  else if (activeTab === 'resets_users') renderResetsUsers(el);
  else if (activeTab === 'settings') renderSettings(el);
}

// 1. OVERVIEW
function renderOverview(el) {
  const s = cache.overview.stats;
  const recent = cache.overview.recent_orders || [];

  el.innerHTML = `
    ${
      s.sample_products > 0
        ? `<div class="alert alert-info" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
            <span><strong>${s.sample_products} sample demo service(s)</strong> are currently shown so you can preview the storefront. Ready to add your own services?</span>
            <button type="button" id="clearSamplesOvBtn" class="btn btn-dark btn-sm">Clear Sample Services</button>
          </div>`
        : ''
    }
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">Completed Revenue</div><div class="stat-val" style="color:var(--green);">$${Number(s.total_revenue_usd).toFixed(2)}</div></div>
      <div class="stat-card"><div class="stat-label">Pending Orders</div><div class="stat-val" style="color:var(--amber);">${s.pending_orders}</div></div>
      <div class="stat-card"><div class="stat-label">Pending Top-Ups</div><div class="stat-val" style="color:var(--blue);">${s.pending_topups}</div></div>
      <div class="stat-card"><div class="stat-label">Pending Key Resets</div><div class="stat-val">${s.pending_resets}</div></div>
      <div class="stat-card"><div class="stat-label">Active Services</div><div class="stat-val" style="color:var(--teal);">${s.active_products} / ${s.total_products}</div></div>
      <div class="stat-card"><div class="stat-label">Available Keys</div><div class="stat-val">${s.available_keys}</div></div>
      <div class="stat-card"><div class="stat-label">Total Orders</div><div class="stat-val">${s.total_orders}</div></div>
      <div class="stat-card"><div class="stat-label">Registered Users</div><div class="stat-val">${s.total_users}</div></div>
    </div>

    <div class="card">
      <div class="panel-head">
        <h2 class="panel-title">Latest Orders</h2>
        <button type="button" class="btn btn-outline btn-sm" id="ovGoOrders">Manage All Orders</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Order</th><th>Customer</th><th>Service</th><th>Amount</th><th>Method</th><th>Status</th></tr></thead>
          <tbody>
            ${
              recent.length
                ? recent
                    .map(
                      (o) => `<tr>
                        <td><strong>${escapeHtml(o.order_code)}</strong></td>
                        <td>${escapeHtml(o.customer_name)}</td>
                        <td>${escapeHtml(o.product_title)} (${escapeHtml(o.package_label)})</td>
                        <td class="tabular">$${Number(o.total_usd).toFixed(2)}</td>
                        <td>${escapeHtml(o.payment_method_name)}</td>
                        <td><span class="status-badge status-${escapeHtml(o.status)}">${escapeHtml(o.status)}</span></td>
                      </tr>`
                    )
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No orders yet.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('ovGoOrders').onclick = () => switchTab('orders');
  document.getElementById('clearSamplesOvBtn')?.addEventListener('click', async () => {
    if (!confirm('Delete all sample demo services? You can add your own services right after.')) return;
    await apiFetch('/api/admin/products/clear-samples', { method: 'POST' });
    showToast('Sample services cleared!');
    switchTab('products');
  });
}

// 2. PRODUCTS & SERVICES
function openProductModal(existing = null) {
  const isEdit = Boolean(existing);
  const selectedCats = new Set(existing?.category_ids || []);
  const packages = existing?.packages?.length
    ? existing.packages
    : [{ label: '1 Day', price_usd: 0.5, is_active: 1 }];

  const body = openModal(
    isEdit ? `Edit Service: ${existing.title}` : 'Add New Service',
    `
    <form id="prodForm">
      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Service / Product Name *</label>
          <input type="text" id="pfTitle" class="form-control" value="${escapeHtml(existing?.title || '')}" required placeholder="e.g. Premium Gaming Panel" />
        </div>
        <div class="form-group">
          <label class="form-label">URL Slug (optional)</label>
          <input type="text" id="pfSlug" class="form-control" value="${escapeHtml(existing?.slug || '')}" placeholder="auto-generated if blank" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Thumbnail Image URL or Upload</label>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <img id="pfImgPreview" src="${escapeHtml(existing?.image_url || '/assets/prod-1.jpg')}" style="width:52px;height:52px;border-radius:10px;object-fit:cover;border:1px solid var(--border);" />
          <input type="text" id="pfImgUrl" class="form-control" style="flex:1;" value="${escapeHtml(existing?.image_url || '/assets/prod-1.jpg')}" />
          <label class="btn btn-outline btn-sm" style="cursor:pointer;">
            Upload Image
            <input type="file" id="pfImgFile" accept="image/*" style="display:none;" />
          </label>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Categories</label>
        <div class="cat-check-grid">
          ${cache.categories
            .map(
              (c) => `<label class="cat-check-chip">
                <input type="checkbox" class="pf-cat" value="${c.id}" ${selectedCats.has(c.id) ? 'checked' : ''} />
                <span>${escapeHtml(c.name)}</span>
              </label>`
            )
            .join('')}
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Description</label>
        <textarea id="pfDesc" class="form-control" style="min-height:66px;">${escapeHtml(existing?.description || '')}</textarea>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">File &amp; Setup Link (Telegram/YouTube URL)</label>
          <input type="text" id="pfSetupUrl" class="form-control" value="${escapeHtml(existing?.setup_url || '')}" placeholder="https://t.me/..." />
        </div>
        <div class="form-group">
          <label class="form-label">Status</label>
          <select id="pfStatus" class="form-control">
            <option value="active" ${existing?.status === 'active' ? 'selected' : ''}>Active (Visible &amp; Buyable)</option>
            <option value="maintenance" ${existing?.status === 'maintenance' ? 'selected' : ''}>Maintenance (Disabled Badge)</option>
            <option value="hidden" ${existing?.status === 'hidden' ? 'selected' : ''}>Hidden (Draft)</option>
          </select>
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Fulfillment Mode</label>
          <select id="pfFulfill" class="form-control">
            <option value="auto_or_manual" ${existing?.fulfillment_mode === 'auto_or_manual' ? 'selected' : ''}>Auto Keys if in stock, else Manual Queue</option>
            <option value="stock_only" ${existing?.fulfillment_mode === 'stock_only' ? 'selected' : ''}>Require License Key Stock Only</option>
            <option value="manual" ${existing?.fulfillment_mode === 'manual' ? 'selected' : ''}>Always Manual Admin Delivery</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Sort Order</label>
          <input type="number" id="pfSort" class="form-control" value="${Number(existing?.sort_order || 0)}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Setup Instructions (Shown in File &amp; Setup modal)</label>
        <textarea id="pfSetupNotes" class="form-control" style="min-height:60px;">${escapeHtml(existing?.setup_notes || '')}</textarea>
      </div>

      <div class="form-group">
        <label class="form-label">Rules &amp; Conditions</label>
        <input type="text" id="pfRules" class="form-control" value="${escapeHtml(existing?.rules_text || 'Instant key delivery.')}" />
      </div>

      <div class="form-group">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <label class="form-label" style="margin:0;">Packages &amp; Pricing (USD) *</label>
          <button type="button" id="addPkgRowBtn" class="btn btn-teal btn-sm">+ Add Package</button>
        </div>
        <div id="pkgRowsWrap"></div>
      </div>

      <div id="pfError" class="alert alert-error" style="display:none;"></div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
        <button type="button" class="btn btn-outline" id="pfCancel">Cancel</button>
        <button type="submit" class="btn btn-blue" id="pfSave">${isEdit ? 'Save Changes' : 'Create Service'}</button>
      </div>
    </form>
  `
  );

  const pkgWrap = body.querySelector('#pkgRowsWrap');
  function addPkgRow(pkg = { id: '', label: '', price_usd: 1.0, is_active: 1 }) {
    const row = document.createElement('div');
    row.className = 'pkg-row';
    row.dataset.pkgId = pkg.id || '';
    row.innerHTML = `
      <input type="text" class="form-control pkg-label" placeholder="Duration (e.g. 1 Day)" value="${escapeHtml(pkg.label)}" required />
      <input type="number" step="0.01" min="0" class="form-control pkg-price" placeholder="USD" value="${Number(pkg.price_usd || 0)}" required />
      <label style="font-size:0.78rem;display:flex;align-items:center;gap:4px;"><input type="checkbox" class="pkg-active" ${pkg.is_active !== 0 ? 'checked' : ''} /> On</label>
      <button type="button" class="btn btn-danger btn-sm pkg-del">✕</button>
    `;
    row.querySelector('.pkg-del').onclick = () => {
      if (pkgWrap.children.length > 1) row.remove();
    };
    pkgWrap.appendChild(row);
  }
  packages.forEach(addPkgRow);
  body.querySelector('#addPkgRowBtn').onclick = () => addPkgRow();

  body.querySelector('#pfImgUrl').oninput = (e) => {
    body.querySelector('#pfImgPreview').src = e.target.value || '/assets/prod-1.jpg';
  };
  body.querySelector('#pfImgFile').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await uploadImageFile(file);
      body.querySelector('#pfImgUrl').value = url;
      body.querySelector('#pfImgPreview').src = url;
      showToast('Image uploaded!');
    } catch (err) {
      showToast(err.message);
    }
  };
  body.querySelector('#pfCancel').onclick = closeModal;

  body.querySelector('#prodForm').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = body.querySelector('#pfError');
    errEl.style.display = 'none';

    const catIds = Array.from(body.querySelectorAll('.pf-cat:checked')).map((el) => Number(el.value));
    const pkgList = Array.from(pkgWrap.querySelectorAll('.pkg-row')).map((row) => ({
      id: row.dataset.pkgId ? Number(row.dataset.pkgId) : undefined,
      label: row.querySelector('.pkg-label').value.trim(),
      price_usd: Number(row.querySelector('.pkg-price').value),
      is_active: row.querySelector('.pkg-active').checked
    }));

    const payload = {
      title: body.querySelector('#pfTitle').value.trim(),
      slug: body.querySelector('#pfSlug').value.trim(),
      image_url: body.querySelector('#pfImgUrl').value.trim(),
      category_ids: catIds,
      description: body.querySelector('#pfDesc').value.trim(),
      setup_url: body.querySelector('#pfSetupUrl').value.trim(),
      setup_notes: body.querySelector('#pfSetupNotes').value.trim(),
      rules_text: body.querySelector('#pfRules').value.trim(),
      status: body.querySelector('#pfStatus').value,
      fulfillment_mode: body.querySelector('#pfFulfill').value,
      sort_order: Number(body.querySelector('#pfSort').value || 0),
      packages: pkgList
    };

    try {
      if (isEdit) {
        await apiFetch(`/api/admin/products/${existing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        showToast('Service updated!');
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        showToast('New service created!');
      }
      closeModal();
      switchTab('products');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  };
}

function renderProducts(el) {
  const hasSamples = cache.products.some((p) => p.is_sample === 1);
  const catMap = Object.fromEntries(cache.categories.map((c) => [c.id, c.name]));

  el.innerHTML = `
    <div class="card">
      <div class="panel-head" style="flex-wrap:wrap;">
        <div>
          <h2 class="panel-title">Services &amp; Products (${cache.products.length})</h2>
          <div style="font-size:0.82rem;color:var(--text-muted);">Add, edit, set maintenance mode, upload images, and configure packages.</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${hasSamples ? `<button type="button" id="clearSamplesBtn" class="btn btn-outline btn-sm">Clear Sample Services</button>` : ''}
          <button type="button" id="addServiceBtn" class="btn btn-blue">+ Add New Service</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Service</th>
              <th>Categories</th>
              <th>Packages &amp; Stock</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              cache.products.length
                ? cache.products
                    .map((p) => {
                      const cats = (p.category_ids || []).map((id) => catMap[id]).filter(Boolean).join(', ') || '—';
                      const pkgs = (p.packages || [])
                        .map((pk) => `${escapeHtml(pk.label)}: $${Number(pk.price_usd).toFixed(2)} (${pk.available_keys} keys)`)
                        .join('<br/>');
                      const badge =
                        p.status === 'active'
                          ? 'status-completed'
                          : p.status === 'maintenance'
                          ? 'status-pending'
                          : 'status-rejected';
                      return `
                        <tr>
                          <td>
                            <div style="display:flex;align-items:center;gap:10px;">
                              <img src="${escapeHtml(p.image_url)}" style="width:44px;height:44px;border-radius:10px;object-fit:cover;" />
                              <div>
                                <strong>${escapeHtml(p.title)}</strong>
                                ${p.is_sample ? `<span style="font-size:0.7rem;color:var(--teal);font-weight:700;margin-left:4px;">(Sample)</span>` : ''}
                                <div style="font-size:0.76rem;color:var(--text-muted);">/product/${escapeHtml(p.slug)}</div>
                              </div>
                            </div>
                          </td>
                          <td>${escapeHtml(cats)}</td>
                          <td style="font-size:0.78rem;line-height:1.45;">${pkgs || 'No packages'}</td>
                          <td><span class="status-badge ${badge}">${escapeHtml(p.status.toUpperCase())}</span></td>
                          <td>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                              <button type="button" class="btn btn-outline btn-sm edit-prod" data-id="${p.id}">Edit</button>
                              <button type="button" class="btn btn-dark btn-sm toggle-maint" data-id="${p.id}">${p.status === 'maintenance' ? 'Set Active' : 'Maintenance'}</button>
                              <button type="button" class="btn btn-danger btn-sm del-prod" data-id="${p.id}">Delete</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
                : `<tr><td colspan="5" style="text-align:center;padding:28px;color:var(--text-muted);">No services yet. Click "+ Add New Service" to add your first service!</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('addServiceBtn').onclick = () => openProductModal(null);
  document.getElementById('clearSamplesBtn')?.addEventListener('click', async () => {
    if (!confirm('Delete all sample services?')) return;
    await apiFetch('/api/admin/products/clear-samples', { method: 'POST' });
    showToast('Sample services deleted!');
    switchTab('products');
  });
  el.querySelectorAll('.edit-prod').forEach((b) => {
    b.onclick = () => {
      const p = cache.products.find((x) => x.id === Number(b.dataset.id));
      if (p) openProductModal(p);
    };
  });
  el.querySelectorAll('.toggle-maint').forEach((b) => {
    b.onclick = async () => {
      const p = cache.products.find((x) => x.id === Number(b.dataset.id));
      if (!p) return;
      const nextStatus = p.status === 'maintenance' ? 'active' : 'maintenance';
      await apiFetch(`/api/admin/products/${p.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus })
      });
      showToast(`Status changed to ${nextStatus}`);
      switchTab('products');
    };
  });
  el.querySelectorAll('.del-prod').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this service and its packages/keys?')) return;
      await apiFetch(`/api/admin/products/${b.dataset.id}`, { method: 'DELETE' });
      showToast('Service deleted');
      switchTab('products');
    };
  });
}

// 3. CATEGORIES
function renderCategories(el) {
  el.innerHTML = `
    <div class="pd-layout">
      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">Categories</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Name</th><th>Order</th><th>Products</th><th>Active</th><th>Actions</th></tr></thead>
            <tbody>
              ${cache.categories
                .map(
                  (c) => `
                  <tr>
                    <td><strong>${escapeHtml(c.name)}</strong><div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(c.slug)}</div></td>
                    <td>${c.sort_order}</td>
                    <td>${c.product_count}</td>
                    <td>${c.is_active ? 'Yes' : 'No'}</td>
                    <td>
                      <div style="display:flex;gap:6px;">
                        <button type="button" class="btn btn-outline btn-sm edit-cat" data-id="${c.id}">Rename</button>
                        <button type="button" class="btn btn-danger btn-sm del-cat" data-id="${c.id}">Delete</button>
                      </div>
                    </td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">Add Category</h2>
        <form id="addCatForm">
          <div class="form-group">
            <label class="form-label">Category Name *</label>
            <input type="text" id="catName" class="form-control" placeholder="e.g. ANDROID, VIP, WINDOWS" required />
          </div>
          <div class="form-group">
            <label class="form-label">Sort Order</label>
            <input type="number" id="catOrder" class="form-control" value="10" />
          </div>
          <button type="submit" class="btn btn-blue" style="width:100%;">Create Category</button>
        </form>
      </section>
    </div>
  `;

  document.getElementById('addCatForm').onsubmit = async (e) => {
    e.preventDefault();
    await apiFetch('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('catName').value.trim(),
        sort_order: Number(document.getElementById('catOrder').value || 0)
      })
    });
    showToast('Category added!');
    switchTab('categories');
  };

  el.querySelectorAll('.edit-cat').forEach((b) => {
    b.onclick = async () => {
      const cat = cache.categories.find((c) => c.id === Number(b.dataset.id));
      const newName = prompt('Enter new category name:', cat.name);
      if (!newName || !newName.trim()) return;
      await apiFetch(`/api/admin/categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: newName.trim() })
      });
      showToast('Category updated!');
      switchTab('categories');
    };
  });

  el.querySelectorAll('.del-cat').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this category?')) return;
      await apiFetch(`/api/admin/categories/${b.dataset.id}`, { method: 'DELETE' });
      showToast('Category deleted');
      switchTab('categories');
    };
  });
}

// 4. LICENSE KEYS
function renderKeys(el) {
  el.innerHTML = `
    <div class="pd-layout">
      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">License Key Inventory (${cache.keys.length})</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Key</th><th>Service &amp; Package</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${
                cache.keys.length
                  ? cache.keys
                      .map(
                        (k) => `<tr>
                          <td><code style="font-size:0.8rem;">${escapeHtml(k.key_value)}</code></td>
                          <td style="font-size:0.8rem;">${escapeHtml(k.product_title)} &mdash; <strong>${escapeHtml(k.package_label)}</strong></td>
                          <td><span class="status-badge ${k.status === 'available' ? 'status-completed' : 'status-pending'}">${escapeHtml(k.status)}</span></td>
                          <td><button type="button" class="btn btn-danger btn-sm del-key" data-id="${k.id}">Delete</button></td>
                        </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);">No keys in inventory.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">Bulk Add License Keys</h2>
        <form id="bulkKeysForm">
          <div class="form-group">
            <label class="form-label">Select Service</label>
            <select id="bkProduct" class="form-control" required>
              ${cache.products.map((p) => `<option value="${p.id}">${escapeHtml(p.title)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Select Package</label>
            <select id="bkPackage" class="form-control" required></select>
          </div>
          <div class="form-group">
            <label class="form-label">Keys (One key per line)</label>
            <textarea id="bkKeysText" class="form-control" style="min-height:140px;font-family:monospace;" placeholder="KEY-XXXX-1111&#10;KEY-XXXX-2222&#10;KEY-XXXX-3333" required></textarea>
          </div>
          <button type="submit" class="btn btn-blue" style="width:100%;">Add Keys to Stock</button>
        </form>
      </section>
    </div>
  `;

  const prodSel = document.getElementById('bkProduct');
  const pkgSel = document.getElementById('bkPackage');
  function syncPackages() {
    const p = cache.products.find((x) => x.id === Number(prodSel.value));
    pkgSel.innerHTML = (p?.packages || [])
      .map((pk) => `<option value="${pk.id}">${escapeHtml(pk.label)} ($${Number(pk.price_usd).toFixed(2)}) — ${pk.available_keys} in stock</option>`)
      .join('');
  }
  prodSel.onchange = syncPackages;
  syncPackages();

  document.getElementById('bulkKeysForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/keys/bulk', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(prodSel.value),
          package_id: Number(pkgSel.value),
          keys_text: document.getElementById('bkKeysText').value
        })
      });
      showToast(`Added ${res.added} key(s) to stock!`);
      switchTab('keys');
    } catch (err) {
      showToast(err.message);
    }
  };

  el.querySelectorAll('.del-key').forEach((b) => {
    b.onclick = async () => {
      await apiFetch(`/api/admin/keys/${b.dataset.id}`, { method: 'DELETE' });
      showToast('Key removed');
      switchTab('keys');
    };
  });
}

// 5. ORDERS
function renderOrders(el) {
  el.innerHTML = `
    <div class="card">
      <div class="panel-head">
        <h2 class="panel-title">Orders &amp; Payment Verification (${cache.orders.length})</h2>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order</th>
              <th>Customer</th>
              <th>Service &amp; Qty</th>
              <th>Payment &amp; TrxID</th>
              <th>Status / Keys</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              cache.orders.length
                ? cache.orders
                    .map((o) => {
                      const cls =
                        o.status === 'completed'
                          ? 'status-completed'
                          : o.status === 'rejected'
                          ? 'status-rejected'
                          : 'status-pending';
                      let keys = [];
                      try {
                        keys = JSON.parse(o.delivered_keys || '[]');
                      } catch {
                        keys = [];
                      }
                      return `
                        <tr>
                          <td><strong>${escapeHtml(o.order_code)}</strong><div style="font-size:0.74rem;color:var(--text-muted);">${new Date(o.created_at).toLocaleString()}</div></td>
                          <td><strong>${escapeHtml(o.customer_name)}</strong><div style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(o.customer_email)}</div></td>
                          <td>${escapeHtml(o.product_title)}<div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(o.package_label)} &times; ${o.quantity} ($${Number(o.total_usd).toFixed(2)})</div></td>
                          <td>
                            <strong>${escapeHtml(o.payment_method_name)}</strong> (${escapeHtml(o.currency_symbol)}${Number(o.total_local).toFixed(2)})
                            ${o.trx_id ? `<div style="font-size:0.76rem;">TrxID: <code>${escapeHtml(o.trx_id)}</code></div>` : ''}
                            ${o.sender_info ? `<div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(o.sender_info)}</div>` : ''}
                          </td>
                          <td>
                            <span class="status-badge ${cls}">${escapeHtml(o.status.toUpperCase())}</span>
                            ${keys.length ? `<div style="font-size:0.74rem;margin-top:4px;font-family:monospace;">${keys.map(escapeHtml).join(', ')}</div>` : ''}
                          </td>
                          <td>
                            ${
                              o.status === 'pending'
                                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                                    <button type="button" class="btn btn-teal btn-sm app-ord" data-id="${o.id}">Approve</button>
                                    <button type="button" class="btn btn-danger btn-sm rej-ord" data-id="${o.id}">Reject</button>
                                  </div>`
                                : `<span style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(o.admin_note || 'Processed')}</span>`
                            }
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No orders yet.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelectorAll('.app-ord').forEach((b) => {
    b.onclick = () => {
      const ord = cache.orders.find((o) => o.id === Number(b.dataset.id));
      const body = openModal(
        `Approve Order ${ord.order_code}`,
        `
        <form id="appOrdForm">
          <p style="font-size:0.88rem;color:var(--text-muted);margin-top:0;">
            Leave <strong>Custom Keys</strong> empty to automatically pull <strong>${ord.quantity}</strong> key(s) from stock, OR paste custom keys below (one per line).
          </p>
          <div class="form-group">
            <label class="form-label">Custom License Key(s) (Optional)</label>
            <textarea id="aoCustomKeys" class="form-control" placeholder="Leave blank to auto-assign from key stock"></textarea>
          </div>
          <div class="form-group">
            <label class="form-label">Admin Note (Optional)</label>
            <input type="text" id="aoNote" class="form-control" value="Verified & delivered" />
          </div>
          <div id="aoErr" class="alert alert-error" style="display:none;"></div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-outline" id="aoCancel">Cancel</button>
            <button type="submit" class="btn btn-teal">Approve &amp; Deliver</button>
          </div>
        </form>
      `
      );
      body.querySelector('#aoCancel').onclick = closeModal;
      body.querySelector('#appOrdForm').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await apiFetch(`/api/admin/orders/${ord.id}/approve`, {
            method: 'POST',
            body: JSON.stringify({
              custom_keys: body.querySelector('#aoCustomKeys').value,
              admin_note: body.querySelector('#aoNote').value
            })
          });
          showToast('Order approved & keys delivered!');
          closeModal();
          switchTab('orders');
        } catch (err) {
          const errEl = body.querySelector('#aoErr');
          errEl.textContent = err.message;
          errEl.style.display = 'block';
        }
      };
    };
  });

  el.querySelectorAll('.rej-ord').forEach((b) => {
    b.onclick = async () => {
      const note = prompt('Rejection reason (if paid by wallet, balance will be refunded):', 'Invalid Transaction ID');
      if (note === null) return;
      await apiFetch(`/api/admin/orders/${b.dataset.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ admin_note: note, refund_wallet: true })
      });
      showToast('Order rejected');
      switchTab('orders');
    };
  });
}

// 6. WALLET TOPUPS
function renderTopups(el) {
  el.innerHTML = `
    <div class="card">
      <h2 class="panel-title" style="margin-bottom:14px;">Wallet Top-Up Requests (${cache.topups.length})</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>User</th><th>Amount</th><th>Method &amp; TrxID</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${
              cache.topups.length
                ? cache.topups
                    .map((t) => {
                      const cls =
                        t.status === 'approved'
                          ? 'status-approved'
                          : t.status === 'rejected'
                          ? 'status-rejected'
                          : 'status-pending';
                      return `
                        <tr>
                          <td><strong>${escapeHtml(t.user_name)}</strong><div style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(t.user_email)}</div></td>
                          <td class="tabular"><strong>$${Number(t.amount_usd).toFixed(2)}</strong><div style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(t.currency_symbol)}${Number(t.amount_local).toFixed(2)}</div></td>
                          <td>${escapeHtml(t.payment_method_name)}<div style="font-size:0.76rem;">TrxID: <code>${escapeHtml(t.trx_id)}</code></div></td>
                          <td><span class="status-badge ${cls}">${escapeHtml(t.status.toUpperCase())}</span></td>
                          <td>
                            ${
                              t.status === 'pending'
                                ? `<div style="display:flex;gap:6px;">
                                    <button type="button" class="btn btn-teal btn-sm app-top" data-id="${t.id}">Approve &amp; Credit</button>
                                    <button type="button" class="btn btn-danger btn-sm rej-top" data-id="${t.id}">Reject</button>
                                  </div>`
                                : `<span style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(t.admin_note || '')}</span>`
                            }
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
                : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No wallet top-up requests yet.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelectorAll('.app-top').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Approve this top-up and credit USD balance to the user wallet?')) return;
      await apiFetch(`/api/admin/topups/${b.dataset.id}/approve`, { method: 'POST', body: '{}' });
      showToast('Wallet credited!');
      switchTab('topups');
    };
  });
  el.querySelectorAll('.rej-top').forEach((b) => {
    b.onclick = async () => {
      const note = prompt('Rejection note:', 'TrxID not found');
      if (note === null) return;
      await apiFetch(`/api/admin/topups/${b.dataset.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ admin_note: note })
      });
      showToast('Top-up rejected');
      switchTab('topups');
    };
  });
}

// 7. BANNERS
function renderBanners(el) {
  el.innerHTML = `
    <div class="pd-layout">
      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">Hero Banners (${cache.banners.length})</h2>
        <div style="display:flex;flex-direction:column;gap:12px;">
          ${cache.banners
            .map(
              (b) => `
              <div style="display:flex;gap:12px;align-items:center;padding:12px;border:1px solid var(--border);border-radius:14px;background:var(--surface-alt);flex-wrap:wrap;">
                <img src="${escapeHtml(b.image_url)}" style="width:120px;height:66px;object-fit:cover;border-radius:10px;" />
                <div style="flex:1;min-width:180px;">
                  <strong>${escapeHtml(b.title)}</strong>
                  <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(b.subtitle)}</div>
                  <div style="font-size:0.75rem;color:var(--teal);">${escapeHtml(b.badge_text)}</div>
                </div>
                <button type="button" class="btn btn-danger btn-sm del-ban" data-id="${b.id}">Delete</button>
              </div>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">Add Hero Banner</h2>
        <form id="banForm">
          <div class="form-group">
            <label class="form-label">Headline *</label>
            <input type="text" id="banTitle" class="form-control" required placeholder="e.g. HOW TO BUY FROM SIYAM SHOP" />
          </div>
          <div class="form-group">
            <label class="form-label">Subtitle</label>
            <input type="text" id="banSub" class="form-control" placeholder="e.g. bKash & Nagad instant guide" />
          </div>
          <div class="form-group">
            <label class="form-label">Badge Text</label>
            <input type="text" id="banBadge" class="form-control" placeholder="e.g. BANGLADESH PAYMENT METHODS" />
          </div>
          <div class="form-group">
            <label class="form-label">Payment Chips (comma-separated)</label>
            <input type="text" id="banTags" class="form-control" placeholder="bKash,Nagad,UPI" />
          </div>
          <div class="form-group">
            <label class="form-label">Link URL</label>
            <input type="text" id="banLink" class="form-control" value="/wallet" />
          </div>
          <div class="form-group">
            <label class="form-label">Banner Image URL or Upload *</label>
            <div style="display:flex;gap:8px;align-items:center;">
              <input type="text" id="banImg" class="form-control" value="/assets/banner-bd.jpg" required />
              <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                Upload
                <input type="file" id="banFile" accept="image/*" style="display:none;" />
              </label>
            </div>
          </div>
          <button type="submit" class="btn btn-blue" style="width:100%;">Add Banner</button>
        </form>
      </section>
    </div>
  `;

  document.getElementById('banFile').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await uploadImageFile(file);
    document.getElementById('banImg').value = url;
    showToast('Banner image uploaded!');
  };

  document.getElementById('banForm').onsubmit = async (e) => {
    e.preventDefault();
    await apiFetch('/api/admin/banners', {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('banTitle').value.trim(),
        subtitle: document.getElementById('banSub').value.trim(),
        badge_text: document.getElementById('banBadge').value.trim(),
        payment_tags: document.getElementById('banTags').value.trim(),
        link_url: document.getElementById('banLink').value.trim(),
        image_url: document.getElementById('banImg').value.trim()
      })
    });
    showToast('Banner added!');
    switchTab('banners');
  };

  el.querySelectorAll('.del-ban').forEach((b) => {
    b.onclick = async () => {
      await apiFetch(`/api/admin/banners/${b.dataset.id}`, { method: 'DELETE' });
      showToast('Banner deleted');
      switchTab('banners');
    };
  });
}

// 8. PAYMENT METHODS & PROMO CODES
function renderPaymentsPromos(el) {
  el.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:20px;">
      <section class="card">
        <div class="panel-head">
          <h2 class="panel-title">Payment Methods &amp; Exchange Rates</h2>
          <button type="button" id="addPmBtn" class="btn btn-blue btn-sm">+ Add Method</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Name</th><th>Currency &amp; Rate (per $1)</th><th>Account Details</th><th>Active</th><th>Actions</th></tr></thead>
            <tbody>
              ${cache.payment_methods
                .map(
                  (m) => `
                  <tr>
                    <td><strong>${escapeHtml(m.name)}</strong><div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(m.subtitle)}</div></td>
                    <td class="tabular">${escapeHtml(m.currency_code)} (${escapeHtml(m.currency_symbol)}${m.exchange_rate})</td>
                    <td style="font-size:0.78rem;max-width:260px;">${escapeHtml(m.account_details)}</td>
                    <td>${m.is_active ? 'Yes' : 'No'}</td>
                    <td>
                      <button type="button" class="btn btn-outline btn-sm edit-pm" data-id="${m.id}">Edit</button>
                    </td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="pd-layout">
        <div class="card">
          <h2 class="panel-title" style="margin-bottom:14px;">Promo Codes</h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Code</th><th>Discount</th><th>Uses</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${cache.promos
                  .map(
                    (pr) => `
                    <tr>
                      <td><strong>${escapeHtml(pr.code)}</strong></td>
                      <td>${pr.discount_type === 'percent' ? `${pr.discount_value}%` : `$${pr.discount_value}`}</td>
                      <td>${pr.used_count} / ${pr.max_uses || '∞'}</td>
                      <td>${pr.is_active ? 'Active' : 'Off'}</td>
                      <td><button type="button" class="btn btn-danger btn-sm del-promo" data-id="${pr.id}">Delete</button></td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h2 class="panel-title" style="margin-bottom:14px;">Create Promo Code</h2>
          <form id="promoForm">
            <div class="form-group">
              <label class="form-label">Promo Code *</label>
              <input type="text" id="prCode" class="form-control" placeholder="e.g. SIYAM20" required />
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">Type</label>
                <select id="prType" class="form-control">
                  <option value="percent">Percentage (%)</option>
                  <option value="fixed">Fixed USD ($)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Value</label>
                <input type="number" step="0.01" min="0.01" id="prVal" class="form-control" value="10" required />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Max Uses (0 = Unlimited)</label>
              <input type="number" id="prMax" class="form-control" value="100" />
            </div>
            <button type="submit" class="btn btn-blue" style="width:100%;">Create Promo Code</button>
          </form>
        </div>
      </section>
    </div>
  `;

  el.querySelectorAll('.edit-pm').forEach((b) => {
    b.onclick = () => {
      const m = cache.payment_methods.find((x) => x.id === Number(b.dataset.id));
      const body = openModal(
        `Edit Payment Method: ${m.name}`,
        `
        <form id="pmEditForm">
          <div class="grid-2">
            <div class="form-group"><label class="form-label">Name</label><input type="text" id="pmName" class="form-control" value="${escapeHtml(m.name)}" required /></div>
            <div class="form-group"><label class="form-label">Subtitle</label><input type="text" id="pmSub" class="form-control" value="${escapeHtml(m.subtitle)}" /></div>
          </div>
          <div class="grid-2">
            <div class="form-group"><label class="form-label">Currency Symbol</label><input type="text" id="pmSym" class="form-control" value="${escapeHtml(m.currency_symbol)}" required /></div>
            <div class="form-group"><label class="form-label">Rate per $1 USD</label><input type="number" step="0.01" id="pmRate" class="form-control" value="${m.exchange_rate}" required /></div>
          </div>
          <div class="form-group"><label class="form-label">Account Details (bKash/Nagad/UPI/Binance ID)</label><textarea id="pmAcc" class="form-control">${escapeHtml(m.account_details)}</textarea></div>
          <div class="form-group"><label class="form-label">Instructions</label><textarea id="pmInst" class="form-control">${escapeHtml(m.instructions)}</textarea></div>
          <div class="form-group"><label><input type="checkbox" id="pmActive" ${m.is_active ? 'checked' : ''} /> Active on Storefront</label></div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-outline" id="pmCancel">Cancel</button>
            <button type="submit" class="btn btn-blue">Save Method</button>
          </div>
        </form>
      `
      );
      body.querySelector('#pmCancel').onclick = closeModal;
      body.querySelector('#pmEditForm').onsubmit = async (e) => {
        e.preventDefault();
        await apiFetch(`/api/admin/payment-methods/${m.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: body.querySelector('#pmName').value.trim(),
            subtitle: body.querySelector('#pmSub').value.trim(),
            currency_symbol: body.querySelector('#pmSym').value.trim(),
            exchange_rate: Number(body.querySelector('#pmRate').value),
            account_details: body.querySelector('#pmAcc').value.trim(),
            instructions: body.querySelector('#pmInst').value.trim(),
            is_active: body.querySelector('#pmActive').checked
          })
        });
        showToast('Payment method saved!');
        closeModal();
        switchTab('payments');
      };
    };
  });

  document.getElementById('addPmBtn').onclick = () => {
    const body = openModal(
      'Add Custom Payment Method',
      `
      <form id="pmAddForm">
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Method Name *</label><input type="text" id="pmaName" class="form-control" required placeholder="e.g. Rocket / PayPal" /></div>
          <div class="form-group"><label class="form-label">Code *</label><input type="text" id="pmaCode" class="form-control" required placeholder="e.g. rocket" /></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Currency Code</label><input type="text" id="pmaCur" class="form-control" value="BDT" /></div>
          <div class="form-group"><label class="form-label">Currency Symbol</label><input type="text" id="pmaSym" class="form-control" value="৳" /></div>
        </div>
        <div class="form-group"><label class="form-label">Rate per $1 USD</label><input type="number" step="0.01" id="pmaRate" class="form-control" value="125" /></div>
        <div class="form-group"><label class="form-label">Account Details</label><textarea id="pmaAcc" class="form-control"></textarea></div>
        <div class="form-group"><label class="form-label">Instructions</label><textarea id="pmaInst" class="form-control"></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-outline" id="pmaCancel">Cancel</button>
          <button type="submit" class="btn btn-blue">Create Method</button>
        </div>
      </form>
    `
    );
    body.querySelector('#pmaCancel').onclick = closeModal;
    body.querySelector('#pmAddForm').onsubmit = async (e) => {
      e.preventDefault();
      await apiFetch('/api/admin/payment-methods', {
        method: 'POST',
        body: JSON.stringify({
          name: body.querySelector('#pmaName').value,
          code: body.querySelector('#pmaCode').value,
          currency_code: body.querySelector('#pmaCur').value,
          currency_symbol: body.querySelector('#pmaSym').value,
          exchange_rate: Number(body.querySelector('#pmaRate').value),
          account_details: body.querySelector('#pmaAcc').value,
          instructions: body.querySelector('#pmaInst').value
        })
      });
      showToast('Payment method added!');
      closeModal();
      switchTab('payments');
    };
  };

  document.getElementById('promoForm').onsubmit = async (e) => {
    e.preventDefault();
    await apiFetch('/api/admin/promos', {
      method: 'POST',
      body: JSON.stringify({
        code: document.getElementById('prCode').value,
        discount_type: document.getElementById('prType').value,
        discount_value: Number(document.getElementById('prVal').value),
        max_uses: Number(document.getElementById('prMax').value)
      })
    });
    showToast('Promo code created!');
    switchTab('payments');
  };

  el.querySelectorAll('.del-promo').forEach((b) => {
    b.onclick = async () => {
      await apiFetch(`/api/admin/promos/${b.dataset.id}`, { method: 'DELETE' });
      showToast('Promo deleted');
      switchTab('payments');
    };
  });
}

// 9. KEY RESETS & USERS
function renderResetsUsers(el) {
  el.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:20px;">
      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">Key Reset Requests (${cache.key_resets.length})</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>User</th><th>Key</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${
                cache.key_resets.length
                  ? cache.key_resets
                      .map(
                        (r) => `
                        <tr>
                          <td><strong>${escapeHtml(r.user_name)}</strong><div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(r.user_email)}</div></td>
                          <td><code>${escapeHtml(r.license_key)}</code></td>
                          <td style="font-size:0.82rem;">${escapeHtml(r.reason)}</td>
                          <td><span class="status-badge status-${escapeHtml(r.status)}">${escapeHtml(r.status.toUpperCase())}</span></td>
                          <td>
                            ${
                              r.status === 'pending'
                                ? `<div style="display:flex;gap:6px;">
                                    <button type="button" class="btn btn-teal btn-sm kr-act" data-id="${r.id}" data-s="approved">Approve</button>
                                    <button type="button" class="btn btn-danger btn-sm kr-act" data-id="${r.id}" data-s="rejected">Reject</button>
                                  </div>`
                                : `<span style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(r.admin_note || '')}</span>`
                            }
                          </td>
                        </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No key reset requests.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h2 class="panel-title" style="margin-bottom:14px;">Registered Users (${cache.users.length})</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Wallet Balance</th><th>Actions</th></tr></thead>
            <tbody>
              ${cache.users
                .map(
                  (u) => `
                  <tr>
                    <td><strong>${escapeHtml(u.name)}</strong></td>
                    <td>${escapeHtml(u.email)}</td>
                    <td style="text-transform:uppercase;font-weight:700;">${escapeHtml(u.role)}</td>
                    <td class="tabular"><strong>$${Number(u.wallet_balance).toFixed(2)}</strong></td>
                    <td>
                      <div style="display:flex;gap:6px;">
                        <button type="button" class="btn btn-outline btn-sm adj-wal" data-id="${u.id}">Adjust Wallet</button>
                      </div>
                    </td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  el.querySelectorAll('.kr-act').forEach((b) => {
    b.onclick = async () => {
      const note = prompt('Admin note (optional):', b.dataset.s === 'approved' ? 'Key reset completed' : 'Not eligible');
      if (note === null) return;
      await apiFetch(`/api/admin/key-resets/${b.dataset.id}/update`, {
        method: 'POST',
        body: JSON.stringify({ status: b.dataset.s, admin_note: note })
      });
      showToast(`Request ${b.dataset.s}`);
      switchTab('resets_users');
    };
  });

  el.querySelectorAll('.adj-wal').forEach((b) => {
    b.onclick = async () => {
      const val = prompt('Enter USD amount to add (or negative to subtract, e.g. 5 or -2):');
      if (!val) return;
      await apiFetch(`/api/admin/users/${b.dataset.id}/adjust-wallet`, {
        method: 'POST',
        body: JSON.stringify({ amount_delta: Number(val) })
      });
      showToast('Wallet balance updated!');
      switchTab('resets_users');
    };
  });
}

// 10. SITE SETTINGS
function renderSettings(el) {
  const s = cache.settings;
  el.innerHTML = `
    <div class="card" style="max-width:780px;">
      <h2 class="panel-title" style="margin-bottom:16px;">Store Branding, Visual Effects &amp; Admin Credentials</h2>
      <form id="settingsForm">
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Store Name</label>
            <input type="text" id="stName" class="form-control" value="${escapeHtml(s.store_name || 'SIYAM SHOP')}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Store Tagline</label>
            <input type="text" id="stTag" class="form-control" value="${escapeHtml(s.store_tagline || '')}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Logo Image URL or Upload</label>
          <div style="display:flex;gap:8px;align-items:center;">
            <input type="text" id="stLogo" class="form-control" value="${escapeHtml(s.logo_url || '/assets/logo.jpg')}" />
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">
              Upload Logo
              <input type="file" id="stLogoFile" accept="image/*" style="display:none;" />
            </label>
          </div>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Telegram Channel URL</label>
            <input type="text" id="stTg" class="form-control" value="${escapeHtml(s.telegram_url || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Support Link URL</label>
            <input type="text" id="stSup" class="form-control" value="${escapeHtml(s.support_url || '')}" />
          </div>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">YouTube URL</label>
            <input type="text" id="stYt" class="form-control" value="${escapeHtml(s.youtube_url || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Music Player Track Title</label>
            <input type="text" id="stMusicTitle" class="form-control" value="${escapeHtml(s.music_title || '')}" />
          </div>
        </div>

        <div class="grid-2" style="margin-bottom:14px;">
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:0.88rem;">
            <input type="checkbox" id="stSnow" ${s.snow_enabled !== 'false' ? 'checked' : ''} /> Enable Snowfall Effect
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:0.88rem;">
            <input type="checkbox" id="stMusic" ${s.music_enabled !== 'false' ? 'checked' : ''} /> Enable Floating Music Player
          </label>
        </div>

        <div class="form-group">
          <label class="form-label">Terms of Service Content</label>
          <textarea id="stTerms" class="form-control">${escapeHtml(s.terms_content || '')}</textarea>
        </div>

        <div class="form-group">
          <label class="form-label">Privacy Policy Content</label>
          <textarea id="stPrivacy" class="form-control">${escapeHtml(s.privacy_content || '')}</textarea>
        </div>

        <hr style="border:none;border-top:1px solid var(--border);margin:18px 0;" />
        <h3 style="margin:0 0 10px;font-size:0.98rem;">Change Admin Login Email / Password (Optional)</h3>
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">New Admin Email</label>
            <input type="email" id="stAdminEmail" class="form-control" placeholder="Leave blank to keep current" />
          </div>
          <div class="form-group">
            <label class="form-label">New Admin Password</label>
            <input type="password" id="stAdminPwd" class="form-control" placeholder="Min 6 chars (leave blank to keep)" />
          </div>
        </div>

        <button type="submit" class="btn btn-blue" style="padding:12px 24px;">Save All Settings</button>
      </form>
    </div>
  `;

  document.getElementById('stLogoFile').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await uploadImageFile(file);
    document.getElementById('stLogo').value = url;
    showToast('Logo uploaded!');
  };

  document.getElementById('settingsForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          store_name: document.getElementById('stName').value.trim(),
          store_tagline: document.getElementById('stTag').value.trim(),
          logo_url: document.getElementById('stLogo').value.trim(),
          telegram_url: document.getElementById('stTg').value.trim(),
          support_url: document.getElementById('stSup').value.trim(),
          youtube_url: document.getElementById('stYt').value.trim(),
          music_title: document.getElementById('stMusicTitle').value.trim(),
          snow_enabled: document.getElementById('stSnow').checked ? 'true' : 'false',
          music_enabled: document.getElementById('stMusic').checked ? 'true' : 'false',
          terms_content: document.getElementById('stTerms').value,
          privacy_content: document.getElementById('stPrivacy').value,
          new_admin_email: document.getElementById('stAdminEmail').value.trim(),
          new_admin_password: document.getElementById('stAdminPwd').value
        })
      });
      showToast('Settings saved!');
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      showToast(err.message);
    }
  };
}

async function init() {
  const me = await mountShell({ activeNav: 'admin' });
  const root = document.getElementById('adminRoot');

  if (!me.user) {
    window.location.href = '/login?next=%2Fadmin';
    return;
  }

  if (me.user.role !== 'admin') {
    root.innerHTML = `
      <div class="empty-state">
        <h1 style="margin:0 0 8px;color:var(--text);">Admin Access Required</h1>
        <p style="margin:0 0 16px;">You are signed in as <strong>${escapeHtml(me.user.email)}</strong> (${escapeHtml(me.user.role)}). Please sign in with an Admin account to manage SIYAM SHOP.</p>
        <a href="/account" class="btn btn-outline">Go to My Account</a>
      </div>
    `;
    return;
  }

  root.innerHTML = `
    <div class="admin-header-bar">
      <div>
        <h1 style="margin:0 0 4px;font-size:1.5rem;font-weight:800;">SIYAM SHOP — Admin Panel</h1>
        <div style="font-size:0.86rem;color:var(--text-muted);">Manage services, categories, license keys, orders, wallet top-ups &amp; store settings.</div>
      </div>
      <div style="display:flex;gap:8px;">
        <a href="/" class="btn btn-outline btn-sm">View Storefront</a>
        <button type="button" id="quickAddServiceTop" class="btn btn-blue btn-sm">+ Add Service</button>
      </div>
    </div>

    <div class="admin-tabs" id="adminTabs">
      <button type="button" class="admin-tab active" data-tab="overview">Overview</button>
      <button type="button" class="admin-tab" data-tab="products">Services / Products</button>
      <button type="button" class="admin-tab" data-tab="categories">Categories</button>
      <button type="button" class="admin-tab" data-tab="keys">License Keys</button>
      <button type="button" class="admin-tab" data-tab="orders">Orders</button>
      <button type="button" class="admin-tab" data-tab="topups">Wallet Top-Ups</button>
      <button type="button" class="admin-tab" data-tab="banners">Banners</button>
      <button type="button" class="admin-tab" data-tab="payments">Payments &amp; Promos</button>
      <button type="button" class="admin-tab" data-tab="resets_users">Key Resets &amp; Users</button>
      <button type="button" class="admin-tab" data-tab="settings">Store Settings</button>
    </div>

    <div id="adminTabContent"></div>
  `;

  document.getElementById('adminModalClose').onclick = closeModal;
  document.getElementById('adminModal').addEventListener('click', (e) => {
    if (e.target.id === 'adminModal') closeModal();
  });

  document.querySelectorAll('.admin-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('quickAddServiceTop').onclick = async () => {
    await switchTab('products');
    openProductModal(null);
  };

  await switchTab('overview');
}

init();
