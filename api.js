window.RtApi = (() => {
  const RESERVED_SUBDOMAINS = ['www', 'app', 'portal', 'api', 'staging'];
  let activeTenant = null;

  function detectSubdomainCode() {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      host.endsWith('.pages.dev')
    ) {
      return '';
    }
    const parts = host.split('.');
    if (parts.length >= 3 && !RESERVED_SUBDOMAINS.includes(parts[0])) {
      return parts[0];
    }
    return '';
  }

  async function initTenant() {
    const res = await fetch('/tenants.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('Gagal memuat daftar RT (tenants.json).');
    const registry = await res.json();

    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('rt') || '').trim().toLowerCase();
    const fromSubdomain = detectSubdomainCode();
    const fromStorage = localStorage.getItem('rtapp_last_tenant') || '';

    const candidate = fromQuery || fromSubdomain || fromStorage || registry.default_tenant;
    const found = registry.tenants && registry.tenants[candidate];

    if (!found) {
      return {
        ok: false,
        requestedCode: candidate,
        availableTenants: Object.keys(registry.tenants || {}).map((k) => ({
          code: k,
          label: registry.tenants[k].label
        }))
      };
    }

    activeTenant = { code: candidate, ...found };
    localStorage.setItem('rtapp_last_tenant', candidate);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && activeTenant.theme_color) {
      metaTheme.setAttribute('content', activeTenant.theme_color);
    }

    return { ok: true, tenant: activeTenant };
  }

  function storageKey(suffix) {
    const code = activeTenant ? activeTenant.code : 'default';
    return `rtapp_${code}_${suffix}`;
  }

  function getToken() {
    return localStorage.getItem(storageKey('token')) || '';
  }

  function setSession(token, user) {
    if (token) localStorage.setItem(storageKey('token'), token);
    if (user) localStorage.setItem(storageKey('user'), JSON.stringify(user));
  }

  function getSavedUser() {
    try {
      return JSON.parse(localStorage.getItem(storageKey('user')) || 'null');
    } catch {
      return null;
    }
  }

  function clearSession() {
    localStorage.removeItem(storageKey('token'));
    localStorage.removeItem(storageKey('user'));
  }

  function getCache(key) {
    try {
      const raw = localStorage.getItem(storageKey(`cache_${key}`));
      return raw ? JSON.parse(raw).data : null;
    } catch {
      return null;
    }
  }

  function setCache(key, data) {
    try {
      localStorage.setItem(
        storageKey(`cache_${key}`),
        JSON.stringify({ ts: Date.now(), data })
      );
    } catch {}
  }

  async function call(action, payload = {}, opts = {}) {
    if (!activeTenant || !activeTenant.gas_url) {
      throw new Error('Konfigurasi RT belum siap.');
    }

    const token = opts.skipAuth ? '' : getToken();
    const response = await fetch(activeTenant.gas_url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, payload })
    });

    const json = await response.json();
    if (!json.ok) {
      if (json.code === 'UNAUTHORIZED') {
        clearSession();
      }
      const err = new Error(json.message || 'Permintaan gagal diproses.');
      err.code = json.code || 'API_ERROR';
      throw err;
    }

    if (opts.cacheKey) {
      setCache(opts.cacheKey, json.data);
    }
    return json.data;
  }

  function formatRupiah(num) {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(Number(num) || 0);
  }

  function buildWaLink(phone, text) {
    const clean = String(phone || '').replace(/\D/g, '');
    return `https://wa.me/${clean}?text=${encodeURIComponent(text || '')}`;
  }

  async function compressImage(file, maxWidth = 1000, quality = 0.72) {
    if (!file) throw new Error('File tidak ditemukan.');

    if (file.type === 'application/pdf') {
      if (file.size > 5 * 1024 * 1024) {
        throw new Error('Ukuran PDF maksimal 5 MB.');
      }
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Gagal membaca file PDF.'));
        reader.readAsDataURL(file);
      });
      return {
        base64: dataUrl,
        mime: 'application/pdf',
        sizeKb: Math.round(file.size / 1024)
      };
    }

    if (!file.type.startsWith('image/')) {
      throw new Error('Format file harus gambar (JPG/PNG/WebP) atau PDF.');
    }

    return new Promise((resolve, reject) => {
      const objUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        let w = img.width;
        let h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const approxBytes = Math.round((dataUrl.length * 3) / 4);
        resolve({
          base64: dataUrl,
          mime: 'image/jpeg',
          sizeKb: Math.round(approxBytes / 1024)
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Gagal memproses gambar.'));
      };
      img.src = objUrl;
    });
  }

  return {
    initTenant,
    getTenant: () => activeTenant,
    getToken,
    setSession,
    getSavedUser,
    clearSession,
    getCache,
    call,
    formatRupiah,
    buildWaLink,
    compressImage
  };
})();