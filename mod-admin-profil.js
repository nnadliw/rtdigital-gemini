window.AdminProfilModals = {
  props: {
    activeModal: { type: String, default: '' }, // 'pin' | 'warga-admin' | 'info-aset' | 'pengaturan'
    user: { type: Object, default: null },
    config: { type: Object, default: () => ({}) }
  },
  emits: ['close', 'refresh', 'toast', 'user-updated'],

  data() {
    return {
      loading: false,
      submitting: false,

      // 1. State Ganti PIN
      pinForm: {
        pin_lama: '',
        pin_baru: '',
        pin_konfirmasi: ''
      },

      // 2. State Data Warga & KK (Admin / Sekretaris)
      kkList: [],
      kkSearch: '',
      showKkForm: false,
      kkForm: {
        id_kk: '',
        no_kk: '',
        nama_kk: '',
        blok_rumah: '',
        no_wa: '',
        status_hunian: 'Tetap',
        tag_khusus: '',
        status_aktif: 'Aktif',
        role: 'WARGA',
        pin_awal: ''
      },
      lastCredWa: null, // { title, nama, no_wa, pin, url }

      // 3. State Kelola Info & Aset
      infoAsetTab: 'info', // 'info' | 'aset'
      infoItems: [],
      showInfoForm: false,
      kategoriInfoList: ['Pengumuman', 'Agenda', 'Jadwal Ronda', 'Tata Tertib', 'Pengurus'],
      infoForm: {
        id_info: '',
        kategori: 'Pengumuman',
        judul: '',
        isi: '',
        tgl_acara: '',
        pin_atas: false,
        status: 'Aktif'
      },
      asetItems: [],
      showAsetForm: false,
      asetForm: {
        id_aset: '',
        nama_barang: '',
        jumlah: 1,
        kondisi: 'Baik',
        lokasi_simpan: '',
        penanggung_jawab: '',
        foto_base64: '',
        foto_mime: '',
        foto_kb: 0,
        existing_foto_url: ''
      },

      // 4. State Pengaturan RT (Admin)
      cfgForm: {
        nama_rt: '',
        alamat_rt: '',
        nama_ketua_rt: '',
        label_rw: '',
        nama_ketua_rw: '',
        nominal_iuran_default: 50000,
        info_rekening: '',
        google_client_id: '',
        template_surat_doc_id: '',
        verify_base_url: '',
        qris_url: '',
        qris_base64: '',
        qris_mime: '',
        hapus_qris: false,
        ttd_ketua_url: '',
        ttd_ketua_base64: '',
        ttd_ketua_mime: '',
        hapus_ttd_ketua: false
      }
    };
  },

  computed: {
    modalTitle() {
      const map = {
        pin: 'Ganti PIN Keamanan',
        'warga-admin': 'Kelola Data Warga & KK',
        'info-aset': 'Kelola Papan Info & Aset RT',
        pengaturan: 'Pengaturan Portal & Surat RT'
      };
      return map[this.activeModal] || '';
    },

    canManageInfo() {
      return this.user && ['ADMIN', 'SEKRETARIS'].includes(this.user.role);
    },

    filteredKkList() {
      const q = this.kkSearch.trim().toLowerCase();
      if (!q) return this.kkList;
      return this.kkList.filter(
        (k) =>
          String(k.nama_kk).toLowerCase().includes(q) ||
          String(k.blok_rumah).toLowerCase().includes(q) ||
          String(k.no_wa).includes(q)
      );
    }
  },

  watch: {
    activeModal(val) {
      this.lastCredWa = null;
      this.showKkForm = false;
      this.showInfoForm = false;
      this.showAsetForm = false;

      if (val === 'pin') {
        this.pinForm = { pin_lama: '', pin_baru: '', pin_konfirmasi: '' };
      } else if (val === 'warga-admin') {
        this.loadKkAdmin();
      } else if (val === 'info-aset') {
        this.infoAsetTab = this.canManageInfo ? 'info' : 'aset';
        this.loadInfoAset();
      } else if (val === 'pengaturan') {
        this.loadAdminConfig();
      }
    }
  },

  methods: {
    // Helper baca gambar: pertahankan PNG transparan jika <= 500 KB (cocok untuk TTD/stempel)
    async prepareImageAsset(file, preservePng = false) {
      if (!file.type.startsWith('image/')) {
        throw new Error('File wajib berupa gambar (JPG, PNG, atau WebP).');
      }
      if (preservePng && file.type === 'image/png' && file.size <= 500 * 1024) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Gagal membaca file PNG.'));
          reader.readAsDataURL(file);
        });
        return { base64: dataUrl, mime: 'image/png', sizeKb: Math.round(file.size / 1024) };
      }
      return RtApi.compressImage(file, 900, 0.82);
    },

    // =====================================
    // 1. GANTI PIN WARGA
    // =====================================
    async submitChangePin() {
      const { pin_lama, pin_baru, pin_konfirmasi } = this.pinForm;
      if (!/^\d{6}$/.test(pin_lama) || !/^\d{6}$/.test(pin_baru)) {
        return this.$emit('toast', { message: 'PIN lama dan PIN baru harus tepat 6 digit angka.', type: 'error' });
      }
      if (pin_baru !== pin_konfirmasi) {
        return this.$emit('toast', { message: 'Konfirmasi PIN baru tidak cocok.', type: 'error' });
      }

      this.submitting = true;
      try {
        await RtApi.call('auth.changePin', { pin_lama, pin_baru });
        this.$emit('toast', { message: 'PIN berhasil diperbarui!', type: 'info' });
        if (this.user) {
          const updatedUser = { ...this.user, wajib_ganti_pin: false };
          RtApi.setSession(RtApi.getToken(), updatedUser);
          this.$emit('user-updated', updatedUser);
        }
        this.$emit('close');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 2. DATA WARGA & KK (ADMIN / SEKRETARIS)
    // =====================================
    async loadKkAdmin() {
      this.loading = true;
      try {
        this.kkList = (await RtApi.call('warga.listKk', { only_aktif: false })) || [];
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    buildLoginWaLink(namaKk, noWa, pin, isReset) {
      const rt = this.config.nama_rt || 'RT';
      const portalUrl = window.location.origin + window.location.pathname;
      const judul = isReset ? `RESET PIN PORTAL ${rt.toUpperCase()}` : `AKSES PORTAL WARGA ${rt.toUpperCase()}`;
      const teks =
        `*${judul}*\n` +
        `Yth. Bapak/Ibu *${namaKk}*,\n\n` +
        `Berikut akses login Portal Warga Digital:\n` +
        `• Link   : ${portalUrl}\n` +
        `• No. WA : ${noWa}\n` +
        `• PIN    : *${pin}*\n\n` +
        `Demi keamanan, silakan segera ganti PIN setelah berhasil masuk.`;
      return RtApi.buildWaLink(noWa, teks);
    },

    openNewKk() {
      this.kkForm = {
        id_kk: '',
        no_kk: '',
        nama_kk: '',
        blok_rumah: '',
        no_wa: '',
        status_hunian: 'Tetap',
        tag_khusus: '',
        status_aktif: 'Aktif',
        role: 'WARGA',
        pin_awal: ''
      };
      this.showKkForm = true;
    },

    openEditKk(k) {
      this.kkForm = {
        id_kk: k.id_kk,
        no_kk: k.no_kk || '',
        nama_kk: k.nama_kk || '',
        blok_rumah: k.blok_rumah || '',
        no_wa: k.no_wa || '',
        status_hunian: k.status_hunian || 'Tetap',
        tag_khusus: k.tag_khusus || '',
        status_aktif: k.status_aktif || 'Aktif',
        role: k.role || 'WARGA',
        pin_awal: ''
      };
      this.showKkForm = true;
    },

    async submitKk() {
      if (!this.kkForm.nama_kk.trim() || !this.kkForm.blok_rumah.trim() || !this.kkForm.no_wa.trim()) {
        return this.$emit('toast', { message: 'Nama KK, blok/rumah, dan No. WA wajib diisi.', type: 'error' });
      }
      if (!this.kkForm.id_kk && this.kkForm.pin_awal && !/^\d{6}$/.test(this.kkForm.pin_awal)) {
        return this.$emit('toast', { message: 'PIN awal harus 6 digit angka (atau kosongkan agar otomatis).', type: 'error' });
      }

      this.submitting = true;
      try {
        const res = await RtApi.call('warga.saveKk', { ...this.kkForm });
        if (res.mode === 'created' && res.pin_awal) {
          this.lastCredWa = {
            title: 'KK Baru Terdaftar! Kirim Akses ke WA?',
            nama: res.nama_kk,
            no_wa: res.no_wa,
            pin: res.pin_awal,
            url: this.buildLoginWaLink(res.nama_kk, res.no_wa, res.pin_awal, false)
          };
        }
        this.$emit('toast', {
          message: res.mode === 'created' ? `KK ${res.nama_kk} berhasil ditambahkan.` : 'Data KK berhasil diperbarui.',
          type: 'info'
        });
        this.showKkForm = false;
        await this.loadKkAdmin();
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    async resetPinKk(k) {
      if (!confirm(`Reset PIN untuk ${k.nama_kk} (${k.blok_rumah})? PIN baru 6 digit akan dibuat otomatis.`)) {
        return;
      }
      this.submitting = true;
      try {
        const res = await RtApi.call('warga.resetPin', { id_kk: k.id_kk });
        this.lastCredWa = {
          title: 'PIN Berhasil Direset! Kirim via WA?',
          nama: res.nama_kk,
          no_wa: res.no_wa,
          pin: res.pin_baru,
          url: this.buildLoginWaLink(res.nama_kk, res.no_wa, res.pin_baru, true)
        };
        this.$emit('toast', { message: `PIN baru ${res.nama_kk}: ${res.pin_baru}`, type: 'info' });
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 3. KELOLA PAPAN INFO & ASET RT
    // =====================================
    async loadInfoAset() {
      this.loading = true;
      try {
        const [infoRes, asetRes] = await Promise.all([
          RtApi.call('info.listPublic', { include_arsip: true }),
          RtApi.call('aset.listPublic')
        ]);
        this.infoItems = infoRes || [];
        this.asetItems = asetRes?.items || [];
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    openNewInfo() {
      this.infoForm = {
        id_info: '',
        kategori: 'Pengumuman',
        judul: '',
        isi: '',
        tgl_acara: '',
        pin_atas: false,
        status: 'Aktif'
      };
      this.showInfoForm = true;
    },

    openEditInfo(item) {
      this.infoForm = {
        id_info: item.id_info,
        kategori: item.kategori,
        judul: item.judul,
        isi: item.isi,
        tgl_acara: item.tgl_acara || '',
        pin_atas: Boolean(item.pin_atas),
        status: item.status || 'Aktif'
      };
      this.showInfoForm = true;
    },

    async submitInfo() {
      if (!this.infoForm.judul.trim() || !this.infoForm.isi.trim()) {
        return this.$emit('toast', { message: 'Judul dan isi informasi wajib diisi.', type: 'error' });
      }
      this.submitting = true;
      try {
        await RtApi.call('info.save', { ...this.infoForm });
        this.$emit('toast', { message: 'Informasi RT berhasil disimpan.', type: 'info' });
        this.showInfoForm = false;
        await this.loadInfoAset();
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    openNewAset() {
      this.asetForm = {
        id_aset: '',
        nama_barang: '',
        jumlah: 1,
        kondisi: 'Baik',
        lokasi_simpan: '',
        penanggung_jawab: '',
        foto_base64: '',
        foto_mime: '',
        foto_kb: 0,
        existing_foto_url: ''
      };
      this.showAsetForm = true;
    },

    openEditAset(item) {
      this.asetForm = {
        id_aset: item.id_aset,
        nama_barang: item.nama_barang,
        jumlah: item.jumlah,
        kondisi: item.kondisi,
        lokasi_simpan: item.lokasi_simpan === '-' ? '' : item.lokasi_simpan,
        penanggung_jawab: item.penanggung_jawab === '-' ? '' : item.penanggung_jawab,
        foto_base64: '',
        foto_mime: '',
        foto_kb: 0,
        existing_foto_url: item.foto_url || ''
      };
      this.showAsetForm = true;
    },

    async onSelectFotoAset(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const comp = await this.prepareImageAsset(file, false);
        this.asetForm.foto_base64 = comp.base64;
        this.asetForm.foto_mime = comp.mime;
        this.asetForm.foto_kb = comp.sizeKb;
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      }
    },

    async submitAset() {
      if (!this.asetForm.nama_barang.trim()) {
        return this.$emit('toast', { message: 'Nama barang wajib diisi.', type: 'error' });
      }
      this.submitting = true;
      try {
        const payload = {
          id_aset: this.asetForm.id_aset,
          nama_barang: this.asetForm.nama_barang.trim(),
          jumlah: Number(this.asetForm.jumlah) || 0,
          kondisi: this.asetForm.kondisi,
          lokasi_simpan: this.asetForm.lokasi_simpan.trim(),
          penanggung_jawab: this.asetForm.penanggung_jawab.trim()
        };
        if (this.asetForm.foto_base64) {
          payload.foto_base64 = this.asetForm.foto_base64;
          payload.foto_mime = this.asetForm.foto_mime;
        }
        await RtApi.call('aset.save', payload);
        this.$emit('toast', { message: 'Inventaris aset berhasil disimpan.', type: 'info' });
        this.showAsetForm = false;
        await this.loadInfoAset();
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 4. PENGATURAN RT + UPLOAD QRIS & TTD
    // =====================================
    async loadAdminConfig() {
      this.loading = true;
      try {
        const cfg = await RtApi.call('admin.getConfig');
        this.cfgForm = {
          nama_rt: cfg.nama_rt || '',
          alamat_rt: cfg.alamat_rt || '',
          nama_ketua_rt: cfg.nama_ketua_rt || '',
          label_rw: cfg.label_rw || '',
          nama_ketua_rw: cfg.nama_ketua_rw || '',
          nominal_iuran_default: Number(cfg.nominal_iuran_default || 0),
          info_rekening: cfg.info_rekening || '',
          google_client_id: cfg.google_client_id || '',
          template_surat_doc_id: cfg.template_surat_doc_id || '',
          verify_base_url: cfg.verify_base_url || '',
          qris_url: cfg.qris_url || '',
          qris_base64: '',
          qris_mime: '',
          hapus_qris: false,
          ttd_ketua_url: cfg.ttd_ketua_url || '',
          ttd_ketua_base64: '',
          ttd_ketua_mime: '',
          hapus_ttd_ketua: false
        };
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    async onSelectConfigImg(e, field) {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const comp = await this.prepareImageAsset(file, field === 'ttd');
        if (field === 'qris') {
          this.cfgForm.qris_base64 = comp.base64;
          this.cfgForm.qris_mime = comp.mime;
          this.cfgForm.hapus_qris = false;
        } else {
          this.cfgForm.ttd_ketua_base64 = comp.base64;
          this.cfgForm.ttd_ketua_mime = comp.mime;
          this.cfgForm.hapus_ttd_ketua = false;
        }
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      }
    },

    async submitAdminConfig() {
      this.submitting = true;
      try {
        const payload = {
          nama_rt: this.cfgForm.nama_rt,
          alamat_rt: this.cfgForm.alamat_rt,
          nama_ketua_rt: this.cfgForm.nama_ketua_rt,
          label_rw: this.cfgForm.label_rw,
          nama_ketua_rw: this.cfgForm.nama_ketua_rw,
          nominal_iuran_default: Number(this.cfgForm.nominal_iuran_default) || 0,
          info_rekening: this.cfgForm.info_rekening,
          google_client_id: this.cfgForm.google_client_id,
          template_surat_doc_id: this.cfgForm.template_surat_doc_id,
          verify_base_url: this.cfgForm.verify_base_url
        };
        if (this.cfgForm.hapus_qris) payload.hapus_qris = true;
        else if (this.cfgForm.qris_base64) {
          payload.qris_base64 = this.cfgForm.qris_base64;
          payload.qris_mime = this.cfgForm.qris_mime;
        }

        if (this.cfgForm.hapus_ttd_ketua) payload.hapus_ttd_ketua = true;
        else if (this.cfgForm.ttd_ketua_base64) {
          payload.ttd_ketua_base64 = this.cfgForm.ttd_ketua_base64;
          payload.ttd_ketua_mime = this.cfgForm.ttd_ketua_mime;
        }

        await RtApi.call('admin.updateConfig', payload);
        this.$emit('toast', { message: 'Pengaturan RT & aset berhasil diperbarui!', type: 'info' });
        this.$emit('refresh');
        this.$emit('close');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    }
  },

  template: `
    <div v-if="activeModal" class="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center">
      <div class="bg-white w-full max-w-md max-h-[90vh] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden shadow-xl">
        <!-- Header -->
        <div class="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <h3 class="text-sm font-bold text-slate-900">{{ modalTitle }}</h3>
          <button @click="$emit('close')" class="w-8 h-8 rounded-full bg-slate-200/70 text-slate-600 inline-flex items-center justify-center">
            <i class="ti ti-x text-base"></i>
          </button>
        </div>

        <div class="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          <div v-if="loading" class="py-10 text-center text-slate-400">Memuat data...</div>

          <!-- ========================================== -->
          <!-- MODAL 1: GANTI PIN WARGA                   -->
          <!-- ========================================== -->
          <form v-else-if="activeModal === 'pin'" @submit.prevent="submitChangePin" class="space-y-3">
            <p class="text-slate-500">Gunakan 6 digit angka yang mudah diingat namun tidak mudah ditebak.</p>
            <div>
              <label class="block font-bold text-slate-700 mb-1">PIN Lama</label>
              <input v-model="pinForm.pin_lama" type="password" inputmode="numeric" maxlength="6" required placeholder="••••••"
                     class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 tracking-widest text-sm" />
            </div>
            <div>
              <label class="block font-bold text-slate-700 mb-1">PIN Baru (6 Digit)</label>
              <input v-model="pinForm.pin_baru" type="password" inputmode="numeric" maxlength="6" required placeholder="••••••"
                     class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 tracking-widest text-sm" />
            </div>
            <div>
              <label class="block font-bold text-slate-700 mb-1">Ulangi PIN Baru</label>
              <input v-model="pinForm.pin_konfirmasi" type="password" inputmode="numeric" maxlength="6" required placeholder="••••••"
                     class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 tracking-widest text-sm" />
            </div>
            <button type="submit" :disabled="submitting"
                    class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
              {{ submitting ? 'Menyimpan...' : 'Simpan PIN Baru' }}
            </button>
          </form>

          <!-- ========================================== -->
          <!-- MODAL 2: DATA WARGA & KK (ADMIN/SEKRETARIS)-->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'warga-admin'">
            <!-- Banner Kirim Akses Login WA -->
            <div v-if="lastCredWa" class="p-3 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2">
              <div class="flex justify-between items-start gap-2">
                <div>
                  <p class="font-bold text-emerald-900">{{ lastCredWa.title }}</p>
                  <p class="text-[11px] text-emerald-800">{{ lastCredWa.nama }} • PIN: <b>{{ lastCredWa.pin }}</b></p>
                </div>
                <button @click="lastCredWa = null" class="text-emerald-700"><i class="ti ti-x text-sm"></i></button>
              </div>
              <a :href="lastCredWa.url" target="_blank"
                 class="w-full py-2 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center justify-center gap-1.5">
                <i class="ti ti-brand-whatsapp text-base"></i> Kirim Akses Login via WA
              </a>
            </div>

            <div v-if="!showKkForm" class="space-y-3">
              <div class="flex items-center gap-2">
                <input v-model="kkSearch" type="text" placeholder="Cari nama, blok, atau WA..."
                       class="flex-1 px-3 py-2 rounded-xl border border-slate-300" />
                <button @click="openNewKk()" class="px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold inline-flex items-center gap-1 shrink-0">
                  <i class="ti ti-plus text-sm"></i> KK Baru
                </button>
              </div>

              <div v-if="filteredKkList.length === 0" class="py-8 text-center text-slate-400">Data KK tidak ditemukan.</div>

              <div v-for="k in filteredKkList" :key="k.id_kk"
                   class="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-2">
                <div class="flex justify-between items-start gap-2">
                  <div>
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <p class="font-bold text-sm text-slate-900">{{ k.nama_kk }}</p>
                      <span class="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">{{ k.role }}</span>
                      <span v-if="k.status_aktif !== 'Aktif'" class="text-[10px] px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold">{{ k.status_aktif }}</span>
                    </div>
                    <p class="text-[11px] text-slate-500 mt-0.5">{{ k.blok_rumah }} • {{ k.status_hunian }} • {{ k.jumlah_jiwa }} jiwa</p>
                    <p class="text-[11px] text-slate-400">WA: {{ k.no_wa }} {{ k.tag_khusus ? '• ' + k.tag_khusus : '' }}</p>
                  </div>
                </div>
                <div class="grid grid-cols-2 gap-2 pt-1">
                  <button @click="openEditKk(k)" class="py-1.5 rounded-lg bg-slate-100 text-slate-700 font-semibold inline-flex items-center justify-center gap-1">
                    <i class="ti ti-edit text-sm"></i> Edit KK
                  </button>
                  <button @click="resetPinKk(k)" :disabled="submitting"
                          class="py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 font-semibold inline-flex items-center justify-center gap-1">
                    <i class="ti ti-key text-sm"></i> Reset PIN
                  </button>
                </div>
              </div>
            </div>

            <!-- Form Tambah / Edit KK -->
            <form v-else @submit.prevent="submitKk" class="space-y-3">
              <div class="flex items-center justify-between pb-2 border-b border-slate-100">
                <p class="font-bold text-slate-800">{{ kkForm.id_kk ? 'Edit Kepala Keluarga' : 'Tambah Kepala Keluarga' }}</p>
                <button type="button" @click="showKkForm = false" class="text-slate-500 underline">Kembali</button>
              </div>

              <div>
                <label class="block font-bold text-slate-700 mb-1">Nama Kepala Keluarga</label>
                <input v-model="kkForm.nama_kk" type="text" required class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Blok / No. Rumah</label>
                  <input v-model="kkForm.blok_rumah" type="text" required placeholder="Blok A / 05" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Nomor WA</label>
                  <input v-model="kkForm.no_wa" type="tel" required placeholder="0812..." class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">No. KK (Opsional)</label>
                  <input v-model="kkForm.no_kk" type="text" inputmode="numeric" maxlength="16" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Status Hunian</label>
                  <select v-model="kkForm.status_hunian" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="Tetap">Tetap</option>
                    <option value="Kontrak">Kontrak</option>
                    <option value="Kos">Kos</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Hak Akses (Role)</label>
                  <select v-model="kkForm.role" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="WARGA">WARGA</option>
                    <option value="BENDAHARA">BENDAHARA</option>
                    <option value="SEKRETARIS">SEKRETARIS</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Status Aktif</label>
                  <select v-model="kkForm.status_aktif" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="Aktif">Aktif</option>
                    <option value="Pindah">Pindah</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Tag Khusus (Opsional)</label>
                  <input v-model="kkForm.tag_khusus" type="text" placeholder="UMKM, Lansia" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div v-if="!kkForm.id_kk">
                  <label class="block font-bold text-slate-700 mb-1">PIN Awal (Opsional)</label>
                  <input v-model="kkForm.pin_awal" type="text" inputmode="numeric" maxlength="6" placeholder="Auto 6 digit"
                         class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>

              <button type="submit" :disabled="submitting"
                      class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
                {{ submitting ? 'Menyimpan...' : 'Simpan Data KK' }}
              </button>
            </form>
          </template>

          <!-- ========================================== -->
          <!-- MODAL 3: KELOLA PAPAN INFO & ASET RT       -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'info-aset'">
            <div v-if="canManageInfo" class="grid grid-cols-2 bg-slate-100 p-1 rounded-xl font-semibold">
              <button @click="infoAsetTab = 'info'; showInfoForm = false"
                      :class="infoAsetTab === 'info' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Papan Info ({{ infoItems.length }})</button>
              <button @click="infoAsetTab = 'aset'; showAsetForm = false"
                      :class="infoAsetTab === 'aset' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Inventaris Aset ({{ asetItems.length }})</button>
            </div>

            <!-- SUB-TAB INFO -->
            <template v-if="infoAsetTab === 'info' && canManageInfo">
              <div v-if="!showInfoForm" class="space-y-3">
                <div class="flex justify-between items-center">
                  <p class="text-slate-500">Pengumuman, agenda, ronda & pengurus.</p>
                  <button @click="openNewInfo()" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold inline-flex items-center gap-1">
                    <i class="ti ti-plus text-sm"></i> Tambah
                  </button>
                </div>
                <div v-for="item in infoItems" :key="item.id_info"
                     class="p-3 rounded-xl border border-slate-200 bg-white flex justify-between items-start gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <span class="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">{{ item.kategori }}</span>
                      <span v-if="item.status !== 'Aktif'" class="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">Arsip</span>
                    </div>
                    <p class="font-bold text-slate-900 mt-1 truncate">{{ item.judul }}</p>
                    <p v-if="item.tgl_acara" class="text-[11px] text-slate-400">{{ item.tgl_acara }}</p>
                  </div>
                  <button @click="openEditInfo(item)" class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold shrink-0">Edit</button>
                </div>
              </div>

              <form v-else @submit.prevent="submitInfo" class="space-y-3">
                <div class="flex justify-between items-center pb-2 border-b border-slate-100">
                  <p class="font-bold text-slate-800">{{ infoForm.id_info ? 'Edit Informasi' : 'Tambah Informasi' }}</p>
                  <button type="button" @click="showInfoForm = false" class="text-slate-500 underline">Kembali</button>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block font-bold text-slate-700 mb-1">Kategori</label>
                    <select v-model="infoForm.kategori" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                      <option v-for="k in kategoriInfoList" :key="k" :value="k">{{ k }}</option>
                    </select>
                  </div>
                  <div>
                    <label class="block font-bold text-slate-700 mb-1">Status</label>
                    <select v-model="infoForm.status" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                      <option value="Aktif">Aktif</option>
                      <option value="Arsip">Arsip (Sembunyikan)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Judul</label>
                  <input v-model="infoForm.judul" type="text" required class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Isi Pengumuman / Detail</label>
                  <textarea v-model="infoForm.isi" rows="3" required class="w-full px-3 py-2 rounded-xl border border-slate-300"></textarea>
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Tanggal / Waktu Acara (Opsional)</label>
                  <input v-model="infoForm.tgl_acara" type="text" placeholder="Minggu, 29 Nov 2026 07:00" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <label class="flex items-center gap-2 text-slate-700">
                  <input v-model="infoForm.pin_atas" type="checkbox" class="rounded text-emerald-600" />
                  <span>Sematkan di paling atas (Penting)</span>
                </label>
                <button type="submit" :disabled="submitting"
                        class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
                  {{ submitting ? 'Menyimpan...' : 'Simpan Informasi' }}
                </button>
              </form>
            </template>

            <!-- SUB-TAB ASET -->
            <template v-else>
              <div v-if="!showAsetForm" class="space-y-3">
                <div class="flex justify-between items-center">
                  <p class="text-slate-500">Daftar barang inventaris milik RT.</p>
                  <button @click="openNewAset()" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold inline-flex items-center gap-1">
                    <i class="ti ti-plus text-sm"></i> Tambah
                  </button>
                </div>
                <div v-for="brg in asetItems" :key="brg.id_aset"
                     class="p-3 rounded-xl border border-slate-200 bg-white flex justify-between items-center gap-2">
                  <div>
                    <p class="font-bold text-slate-900">{{ brg.nama_barang }} ({{ brg.jumlah }} unit)</p>
                    <p class="text-[11px] text-slate-500">{{ brg.kondisi }} • {{ brg.lokasi_simpan }}</p>
                  </div>
                  <button @click="openEditAset(brg)" class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold shrink-0">Edit</button>
                </div>
              </div>

              <form v-else @submit.prevent="submitAset" class="space-y-3">
                <div class="flex justify-between items-center pb-2 border-b border-slate-100">
                  <p class="font-bold text-slate-800">{{ asetForm.id_aset ? 'Edit Aset' : 'Tambah Aset Baru' }}</p>
                  <button type="button" @click="showAsetForm = false" class="text-slate-500 underline">Kembali</button>
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Nama Barang</label>
                  <input v-model="asetForm.nama_barang" type="text" required placeholder="Kursi Plastik / Tenda" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block font-bold text-slate-700 mb-1">Jumlah (Unit)</label>
                    <input v-model.number="asetForm.jumlah" type="number" min="0" required class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label class="block font-bold text-slate-700 mb-1">Kondisi</label>
                    <select v-model="asetForm.kondisi" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                      <option value="Baik">Baik</option>
                      <option value="Rusak Ringan">Rusak Ringan</option>
                      <option value="Rusak Berat">Rusak Berat</option>
                    </select>
                  </div>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block font-bold text-slate-700 mb-1">Lokasi Simpan</label>
                    <input v-model="asetForm.lokasi_simpan" type="text" placeholder="Gudang Balai RT" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label class="block font-bold text-slate-700 mb-1">Penanggung Jawab</label>
                    <input v-model="asetForm.penanggung_jawab" type="text" placeholder="Pak RT" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Foto Barang (Opsional)</label>
                  <input type="file" accept="image/*" @change="onSelectFotoAset"
                         class="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold" />
                  <img v-if="asetForm.foto_base64 || asetForm.existing_foto_url"
                       :src="asetForm.foto_base64 || asetForm.existing_foto_url"
                       class="mt-2 w-24 h-24 object-cover rounded-xl border" />
                </div>
                <button type="submit" :disabled="submitting"
                        class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
                  {{ submitting ? 'Menyimpan...' : 'Simpan Aset' }}
                </button>
              </form>
            </template>
          </template>

          <!-- ========================================== -->
          <!-- MODAL 4: PENGATURAN RT + UPLOAD QRIS & TTD -->
          <!-- ========================================== -->
          <form v-else-if="activeModal === 'pengaturan'" @submit.prevent="submitAdminConfig" class="space-y-3">
            <div>
              <label class="block font-bold text-slate-700 mb-1">Nama RT / RW (Kop Surat & Portal)</label>
              <input v-model="cfgForm.nama_rt" type="text" required class="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div>
              <label class="block font-bold text-slate-700 mb-1">Alamat Wilayah RT</label>
              <textarea v-model="cfgForm.alamat_rt" rows="2" class="w-full px-3 py-2 rounded-xl border border-slate-300"></textarea>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-bold text-slate-700 mb-1">Nama Ketua RT</label>
                <input v-model="cfgForm.nama_ketua_rt" type="text" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>
              <div>
                <label class="block font-bold text-slate-700 mb-1">Label RW</label>
                <input v-model="cfgForm.label_rw" type="text" placeholder="RW 001" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-bold text-slate-700 mb-1">Nama Ketua RW (Opsional)</label>
                <input v-model="cfgForm.nama_ketua_rw" type="text" placeholder="Kosong = titik-titik" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>
              <div>
                <label class="block font-bold text-slate-700 mb-1">Iuran Bulanan (Rp)</label>
                <input v-model.number="cfgForm.nominal_iuran_default" type="number" min="0" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>
            </div>
            <div>
              <label class="block font-bold text-slate-700 mb-1">Info Rekening / E-Wallet Kas RT</label>
              <input v-model="cfgForm.info_rekening" type="text" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>

            <!-- Upload QRIS -->
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex justify-between items-center">
                <label class="font-bold text-slate-700">Gambar QRIS Kas RT</label>
                <button v-if="(cfgForm.qris_url || cfgForm.qris_base64) && !cfgForm.hapus_qris"
                        type="button" @click="cfgForm.hapus_qris = true; cfgForm.qris_base64 = ''"
                        class="text-[11px] text-rose-600 font-semibold">Hapus</button>
              </div>
              <input type="file" accept="image/*" @change="onSelectConfigImg($event, 'qris')"
                     class="w-full text-xs file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-emerald-100 file:text-emerald-800 file:font-semibold" />
              <img v-if="!cfgForm.hapus_qris && (cfgForm.qris_base64 || cfgForm.qris_url)"
                   :src="cfgForm.qris_base64 || cfgForm.qris_url"
                   class="w-28 rounded-lg border bg-white p-1" />
            </div>

            <!-- Upload TTD / Stempel Ketua RT -->
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex justify-between items-center">
                <label class="font-bold text-slate-700">TTD / Stempel Ketua RT (PNG disarankan)</label>
                <button v-if="(cfgForm.ttd_ketua_url || cfgForm.ttd_ketua_base64) && !cfgForm.hapus_ttd_ketua"
                        type="button" @click="cfgForm.hapus_ttd_ketua = true; cfgForm.ttd_ketua_base64 = ''"
                        class="text-[11px] text-rose-600 font-semibold">Hapus</button>
              </div>
              <input type="file" accept="image/*" @change="onSelectConfigImg($event, 'ttd')"
                     class="w-full text-xs file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-emerald-100 file:text-emerald-800 file:font-semibold" />
              <img v-if="!cfgForm.hapus_ttd_ketua && (cfgForm.ttd_ketua_base64 || cfgForm.ttd_ketua_url)"
                   :src="cfgForm.ttd_ketua_base64 || cfgForm.ttd_ketua_url"
                   class="h-16 rounded-lg border bg-white p-1 object-contain" />
            </div>

            <!-- Opsi Lanjutan -->
            <details class="p-3 rounded-xl border border-slate-200 bg-white">
              <summary class="font-bold text-slate-700 cursor-pointer">Pengaturan Lanjutan (Opsional)</summary>
              <div class="mt-3 space-y-2.5">
                <div>
                  <label class="block font-semibold text-slate-600 mb-1">URL Cek QR Surat (verify_base_url)</label>
                  <input v-model="cfgForm.verify_base_url" type="url" placeholder="https://rt04.domainmu.id/?cek="
                         class="w-full px-3 py-2 rounded-lg border border-slate-300" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-600 mb-1">ID Template Google Docs Surat</label>
                  <input v-model="cfgForm.template_surat_doc_id" type="text" placeholder="Kosongkan untuk format bawaan"
                         class="w-full px-3 py-2 rounded-lg border border-slate-300" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-600 mb-1">Google OAuth Client ID</label>
                  <input v-model="cfgForm.google_client_id" type="text" placeholder="xxx.apps.googleusercontent.com"
                         class="w-full px-3 py-2 rounded-lg border border-slate-300" />
                </div>
              </div>
            </details>

            <button type="submit" :disabled="submitting"
                    class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
              {{ submitting ? 'Menyimpan Pengaturan...' : 'Simpan Pengaturan RT' }}
            </button>
          </form>
        </div>
      </div>
    </div>
  `
};