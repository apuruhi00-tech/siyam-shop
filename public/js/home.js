import { apiFetch, escapeHtml, mountShell } from './common.js';

let storefrontData = null;
let currentCategory = 'all';
let currentSearch = '';
let currentSlide = 0;
let slideTimer = null;

function renderBanners(banners) {
  const track = document.getElementById('sliderTrack');
  const dots = document.getElementById('dots');
  if (!banners.length) {
    document.querySelector('.hero-section').style.display = 'none';
    return;
  }

  track.innerHTML = banners
    .map((b) => {
      const tags = String(b.payment_tags || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return `
        <a href="${escapeHtml(b.link_url || '#')}" class="slide" ${
        b.link_url?.startsWith('http') ? 'target="_blank" rel="noopener noreferrer"' : ''
      }>
          <img src="${escapeHtml(b.image_url)}" alt="${escapeHtml(b.title)}" class="slide-bg" />
          <div class="slide-scrim"></div>
          <div class="slide-content">
            ${b.badge_text ? `<span class="slide-badge">${escapeHtml(b.badge_text)}</span>` : ''}
            <h2 class="slide-title">${escapeHtml(b.title)}</h2>
            ${b.subtitle ? `<p class="slide-sub">${escapeHtml(b.subtitle)}</p>` : ''}
            ${
              tags.length
                ? `<div class="slide-tags">${tags
                    .map((t) => `<span class="pay-chip">${escapeHtml(t)}</span>`)
                    .join('')}</div>`
                : ''
            }
          </div>
        </a>
      `;
    })
    .join('');

  dots.innerHTML = banners
    .map(
      (_, i) =>
        `<button type="button" class="dot ${i === 0 ? 'active' : ''}" data-slide="${i}" aria-label="Slide ${i + 1}"></button>`
    )
    .join('');

  function goToSlide(idx) {
    currentSlide = (idx + banners.length) % banners.length;
    track.style.transform = `translateX(-${currentSlide * 100}%)`;
    dots.querySelectorAll('.dot').forEach((d, i) => {
      d.classList.toggle('active', i === currentSlide);
    });
  }

  document.getElementById('sliderPrev').onclick = () => {
    goToSlide(currentSlide - 1);
    resetTimer();
  };
  document.getElementById('sliderNext').onclick = () => {
    goToSlide(currentSlide + 1);
    resetTimer();
  };
  dots.querySelectorAll('.dot').forEach((btn) => {
    btn.onclick = () => {
      goToSlide(Number(btn.dataset.slide));
      resetTimer();
    };
  });

  function resetTimer() {
    clearInterval(slideTimer);
    if (banners.length > 1) {
      slideTimer = setInterval(() => goToSlide(currentSlide + 1), 5500);
    }
  }
  resetTimer();
}

function renderCategories(categories) {
  const tabs = document.getElementById('tabs');
  const allBtn = `<button type="button" class="cat-pill ${currentCategory === 'all' ? 'active' : ''}" data-cat="all">All</button>`;
  const catBtns = categories
    .map(
      (c) =>
        `<button type="button" class="cat-pill ${currentCategory === c.slug ? 'active' : ''}" data-cat="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</button>`
    )
    .join('');
  tabs.innerHTML = allBtn + catBtns;

  tabs.querySelectorAll('.cat-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentCategory = btn.dataset.cat;
      tabs.querySelectorAll('.cat-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderProducts();
    });
  });
}

function openSetupModal(product) {
  const modal = document.getElementById('setupModal');
  document.getElementById('setupModalTitle').textContent = `${product.title} — File & Setup`;
  document.getElementById('setupModalBody').textContent =
    product.setup_notes || 'Follow the setup guide link below or contact Support for installation assistance.';
  const linkEl = document.getElementById('setupModalLink');
  if (product.setup_url) {
    linkEl.href = product.setup_url;
    linkEl.style.display = 'inline-flex';
  } else {
    linkEl.style.display = 'none';
  }
  modal.classList.add('open');
}

function renderProducts() {
  const grid = document.getElementById('grid');
  const products = storefrontData?.products || [];
  const filtered = products.filter((p) => {
    const matchCat =
      currentCategory === 'all' || p.categories.some((c) => c.slug === currentCategory);
    const q = currentSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.categories.some((c) => c.name.toLowerCase().includes(q));
    return matchCat && matchSearch;
  });

  if (!filtered.length) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <h3 style="margin:0 0 6px;color:var(--text);">No services found</h3>
        <p style="margin:0 0 14px;">${
          products.length === 0
            ? 'No services have been added yet. Add services from the Admin Panel.'
            : 'Try choosing a different category or clearing your search.'
        }</p>
        ${
          products.length === 0
            ? `<a href="/admin" class="btn btn-blue">Open Admin Panel</a>`
            : `<button type="button" class="btn btn-outline" id="resetFilterBtn">Show All Services</button>`
        }
      </div>
    `;
    document.getElementById('resetFilterBtn')?.addEventListener('click', () => {
      currentCategory = 'all';
      currentSearch = '';
      document.getElementById('searchInput').value = '';
      renderCategories(storefrontData.categories);
      renderProducts();
    });
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const isMaint = p.status === 'maintenance';
      return `
        <article class="p-card">
          <div class="p-thumb-wrap">
            <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.title)}" loading="lazy" />
            ${isMaint ? `<span class="p-maint-badge">MAINTENANCE</span>` : ''}
          </div>
          <span class="p-title-pill" title="${escapeHtml(p.title)}">${escapeHtml(p.title)}</span>
          <div class="p-price-line tabular">
            <span>From</span> $${Number(p.min_price_usd || 0).toFixed(2)}
          </div>
          <div class="p-actions">
            <button type="button" class="btn btn-teal setup-trigger" data-id="${p.id}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10" fill="rgba(255,255,255,0.22)"/><polygon points="10,8 16,12 10,16" fill="#fff"/></svg>
              FILE &amp; SETUP
            </button>
            ${
              isMaint
                ? `<button type="button" class="btn btn-maint" disabled>MAINTENANCE</button>`
                : `<a href="/product/${escapeHtml(p.slug)}" class="btn btn-blue">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
                    BUY NOW
                  </a>`
            }
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('.setup-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = products.find((x) => x.id === Number(btn.dataset.id));
      if (prod) openSetupModal(prod);
    });
  });
}

function renderRecentOrders(orders) {
  const list = document.getElementById('recentOrdersList');
  if (!orders?.length) {
    list.innerHTML = `<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:0.88rem;">No completed orders yet.</div>`;
    return;
  }
  list.innerHTML = orders
    .map((o) => {
      const initial = (o.customer_name || 'U').trim().charAt(0).toUpperCase();
      return `
        <div class="ro-row">
          <div class="ro-cust">
            <span class="ro-avatar">${escapeHtml(initial)}</span>
            <div class="ro-info">
              <div class="ro-name">${escapeHtml(o.customer_name)}</div>
              <div class="ro-item">${escapeHtml(o.product_title)} &mdash; ${escapeHtml(o.package_label)}</div>
            </div>
          </div>
          <span class="status-badge status-completed">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><polyline points="2 12 7 17 14 7"/><polyline points="10 12 15 17 22 7"/></svg>
            Completed
          </span>
        </div>
      `;
    })
    .join('');
}

async function init() {
  await mountShell({ activeNav: 'home' });

  storefrontData = await apiFetch('/api/storefront');
  const settings = storefrontData.settings || {};
  document.title = `${settings.store_name || 'SIYAM SHOP'} — Digital Store`;

  document.getElementById('ytLink').href = settings.youtube_url || 'https://youtube.com';
  document.getElementById('tgLink').href = settings.telegram_url || '#';

  renderBanners(storefrontData.banners || []);
  renderCategories(storefrontData.categories || []);
  renderProducts();
  renderRecentOrders(storefrontData.recent_orders || []);

  document.getElementById('searchInput').addEventListener('input', (e) => {
    currentSearch = e.target.value;
    renderProducts();
  });

  // Setup modal bindings
  const modal = document.getElementById('setupModal');
  document.getElementById('setupModalClose').onclick = () => modal.classList.remove('open');
  document.getElementById('setupModalCancel').onclick = () => modal.classList.remove('open');
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });

  // Live recent orders refresh every 15s
  setInterval(async () => {
    try {
      const res = await apiFetch('/api/recent-orders');
      renderRecentOrders(res.recent_orders);
    } catch {
      // ignore transient errors
    }
  }, 15000);
}

init();
