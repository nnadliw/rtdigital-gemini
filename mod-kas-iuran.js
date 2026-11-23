window.KasIuranModals = {
  props: {
    activeModal: { type: String, default: '' }, // 'bayar' | 'verif' | 'tunai' | 'kas'
    user: { type: Object, default: null },
    config: { type: Object, default: () => ({}) },
    tahun: { type: String, required: true },
    kasItem: { type: Object, default: null } // Diisi saat mode Edit/Batal Kas
  },
  emits: ['close', 'refresh', 'toast'],

  data() {
    return {
      loading: false,
      submitting: false,

      bulanList: [
        { k: '01', l: 'Jan' }, { k: '02', l: 'Feb' }, { k: '03', l: 'Mar' },
        { k: '04', l: 'Apr' }, { k: '05', l: 'Mei' }, { k: '06', l: 'Jun' },
        { k: '07', l: 'Jul' }, { k: '08', l: 'Agu' }, { k: '09', l: 'Sep' },
        { k: '10', l: 'Okt' }, { k: '11', l: 'Nov' }, { k: '12', l: 'Des' }
      ],
      kategoriKasList: [
        'Iuran Bulanan', 'Donasi', 'Kebersihan', 'Keamanan', 'Sosial', 'Operasional', 'Lainnya'
      ],

      // 1. State Bayar Iuran (Warga)
      bayarTab: 'form', // 'form' | 'riwayat'
      myInfoBayar: {},
      myRiwayat: [],
      bayarForm: {
        mode: 'bulanan', // 'bulanan' | 'insidental'
        nama_insidental: '',
        nominal_insidental: '',
        periodes: [],
        metode_bayar: 'Transfer',
        catatan: '',
        bukti_base64: '',
        bukti_mime: '',
        bukti_kb: 0
      },

      // 2. State Verifikasi (Bendahara)
      pendingItems: [],
      rejectTargetId: '',
      rejectReason: '',
      lastReceiptWa: null, // { nama, url, info }

      // 3. State Setoran Tunai (Bendahara)
      kkList: [],
      kkSearch: '',
      tunaiForm: {
        id_kk: '',
        mode: 'bulanan', // 'bulanan' | 'insidental'
        nama_insidental: '',
        periodes: [],
        nominal: 0,
        metode_bayar: 'Tunai',
        catatan: ''
      },

      // 4. State Tambah / Edit / Batal Kas (Bendahara)
      kasForm: {
        id_kas: '',
        tanggal: '',
        tipe: 'Keluar',
        kategori: 'Operasional',
        deskripsi: '',
        nominal: '',
        tampil_publik: true,
        nota_base64: '',
        nota_mime: '',
        nota_kb: 0,
        existing_nota_url: '',
        hapus_nota: false
      },
      showCancelBox: false,
      cancelReason: ''
    };
  },

  computed: {
    modalTitle() {
      const map = {
        bayar: 'Bayar & Riwayat Iuran',
        verif: 'Antrean Verifikasi Iuran',
        tunai: 'Catat Setoran Tunai',
        kas: this.kasForm.id_kas ? 'Edit / Batal Transaksi Kas' : 'Catat Transaksi Kas RT'
      };
      return map[this.activeModal] || '';
    },

    // Peta status bulan milik warga untuk tahun aktif (mencegah klik dobel)
    myMonthStatusMap() {
      const map = {};
      const rank = { 'Lunas': 3, 'Menunggu Verifikasi': 2, 'Ditolak': 1 };
      this.myRiwayat.forEach((r) => {
        if (r.jenis_iuran !== 'Wajib Bulanan' || r.status === 'Dibatalkan') return;
        if (!String(r.periode).startsWith(`${this.tahun}-`)) return;
        const mm = String(r.periode).split('-')[1];
        if (!map[mm] || (rank[r.status] || 0) > (rank[map[mm]] || 0)) {
          map[mm] = r.status;
        }
      });
      return map;
    },

    nominalDefault() {
      return Number(this.myInfoBayar.nominal_iuran_default || this.config.nominal_iuran_default || 0);
    },

    totalBayarWarga() {
      return this.bayarForm.periodes.length * this.nominalDefault;
    },

    filteredKkList() {
      const q = this.kkSearch.trim().toLowerCase();
      if (!q) return this.kkList;
      return this.kkList.filter(
        (k) =>
          String(k.nama_kk).toLowerCase().includes(q) ||
          String(k.blok_rumah).toLowerCase().includes(q)
      );
    },

    totalBayarTunai() {
      return this.tunaiForm.periodes.length * (Number(this.tunaiForm.nominal) || 0);
    }
  },

  watch: {
    activeModal(val) {
      this.lastReceiptWa = null;
      this.rejectTargetId = '';
      this.rejectReason = '';
      this.showCancelBox = false;
      this.cancelReason = '';

      if (val === 'bayar') this.initBayarModal();
      else if (val === 'verif') this.initVerifModal();
      else if (val === 'tunai') this.initTunaiModal();
      else if (val === 'kas') this.initKasModal();
    }
  },

  methods: {
    rp: RtApi.formatRupiah,

    todayDateStr() {
      return new Date().toLocaleDateString('sv-SE');
    },

    copyText(text) {
      if (!text) return;
      navigator.clipboard?.writeText(text);
      this.$emit('toast', { message: 'Disalin ke clipboard.', type: 'info' });
    },

    // =====================================
    // 1. BAYAR IURAN WARGA
    // =====================================
    async initBayarModal() {
      this.bayarTab = 'form';
      this.bayarForm = {
        periodes: [],
        metode_bayar: 'Transfer',
        catatan: '',
        bukti_base64: '',
        bukti_mime: '',
        bukti_kb: 0
      };
      this.loading = true;
      try {
        const res = await RtApi.call('iuran.myHistory');
        this.myInfoBayar = res.info_pembayaran || {};
        this.myRiwayat = res.riwayat || [];
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    togglePeriode(targetArr, mm) {
      const per = `${this.tahun}-${mm}`;
      const idx = targetArr.indexOf(per);
      if (idx >= 0) targetArr.splice(idx, 1);
      else targetArr.push(per);
      targetArr.sort();
    },

    async onSelectBukti(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const comp = await RtApi.compressImage(file, 1000, 0.72);
        this.bayarForm.bukti_base64 = comp.base64;
        this.bayarForm.bukti_mime = comp.mime;
        this.bayarForm.bukti_kb = comp.sizeKb;
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      }
    },

    async submitBayarWarga() {
      const isInsidental = this.bayarForm.mode === 'insidental';
      if (!isInsidental && this.bayarForm.periodes.length === 0) {
        return this.$emit('toast', { message: 'Pilih minimal 1 bulan iuran.', type: 'error' });
      }
      if (isInsidental && (!this.bayarForm.nama_insidental.trim() || Number(this.bayarForm.nominal_insidental) <= 0)) {
        return this.$emit('toast', { message: 'Isi nama kegiatan/sumbangan dan nominalnya.', type: 'error' });
      }
      if (!this.bayarForm.bukti_base64) {
        return this.$emit('toast', { message: 'Lampirkan foto bukti transfer/QRIS.', type: 'error' });
      }

      const curPeriod = new Date().toISOString().slice(0, 7); // YYYY-MM
      this.submitting = true;
      try {
        await RtApi.call('iuran.submit', {
          periodes: isInsidental ? [curPeriod] : this.bayarForm.periodes,
          jenis_iuran: isInsidental ? `Insidental: ${this.bayarForm.nama_insidental.trim()}` : 'Wajib Bulanan',
          nominal: isInsidental ? Number(this.bayarForm.nominal_insidental) : this.nominalDefault,
          metode_bayar: this.bayarForm.metode_bayar,
          bukti_base64: this.bayarForm.bukti_base64,
          bukti_mime: this.bayarForm.bukti_mime,
          catatan: this.bayarForm.catatan
        });
        this.$emit('toast', { message: 'Bukti pembayaran terkirim! Menunggu verifikasi bendahara.', type: 'info' });
        await this.initBayarModal();
        this.bayarTab = 'riwayat';
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 2. VERIFIKASI IURAN (BENDAHARA)
    // =====================================
    async initVerifModal() {
      this.loading = true;
      try {
        const res = await RtApi.call('iuran.pendingList');
        this.pendingItems = res.items || [];
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    buildReceiptLink(kk, periodesText, totalNominal, metode) {
      const rt = this.config.nama_rt || 'RT';
      const teks =
        `*E-KUITANSI IURAN ${rt.toUpperCase()}*\n` +
        `Yth. Bapak/Ibu *${kk.nama_kk}* (${kk.blok_rumah})\n\n` +
        `Pembayaran iuran Anda telah *LUNAS* dan tercatat di kas RT:\n` +
        `• Periode : ${periodesText}\n` +
        `• Nominal : ${this.rp(totalNominal)}\n` +
        `• Metode  : ${metode}\n` +
        `• Petugas : ${this.user?.nama_kk || 'Bendahara'}\n\n` +
        `Terima kasih atas partisipasinya.`;
      return RtApi.buildWaLink(kk.no_wa, teks);
    },

    async processVerify(item, keputusan) {
      if (keputusan === 'Ditolak' && !this.rejectReason.trim()) {
        return this.$emit('toast', { message: 'Isi alasan penolakan terlebih dahulu.', type: 'error' });
      }

      this.submitting = true;
      try {
        const res = await RtApi.call('iuran.verify', {
          id_iuran: item.id_iuran,
          keputusan,
          catatan: keputusan === 'Ditolak' ? this.rejectReason.trim() : ''
        });

        this.pendingItems = this.pendingItems.filter((p) => p.id_iuran !== item.id_iuran);
        this.rejectTargetId = '';
        this.rejectReason = '';

        if (keputusan === 'Lunas' && res.kk?.no_wa) {
          this.lastReceiptWa = {
            nama: res.kk.nama_kk,
            info: `Periode ${res.periode} (${this.rp(res.nominal)})`,
            url: this.buildReceiptLink(res.kk, res.periode, res.nominal, item.metode_bayar)
          };
        }

        this.$emit('toast', {
          message: keputusan === 'Lunas' ? 'Disetujui & otomatis tercatat di Kas RT!' : 'Bukti bayar ditolak.',
          type: 'info'
        });
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 3. SETORAN TUNAI (BENDAHARA)
    // =====================================
    async initTunaiModal() {
      this.kkSearch = '';
      this.tunaiForm = {
        id_kk: '',
        periodes: [],
        nominal: Number(this.config.nominal_iuran_default || 50000),
        metode_bayar: 'Tunai',
        catatan: ''
      };
      this.loading = true;
      try {
        this.kkList = await RtApi.call('warga.listKk', { only_aktif: true });
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    async submitTunai() {
      const isInsidental = this.tunaiForm.mode === 'insidental';
      if (!this.tunaiForm.id_kk) {
        return this.$emit('toast', { message: 'Pilih Kepala Keluarga terlebih dahulu.', type: 'error' });
      }
      if (!isInsidental && this.tunaiForm.periodes.length === 0) {
        return this.$emit('toast', { message: 'Pilih minimal 1 bulan iuran.', type: 'error' });
      }
      if (isInsidental && (!this.tunaiForm.nama_insidental.trim() || Number(this.tunaiForm.nominal) <= 0)) {
        return this.$emit('toast', { message: 'Isi nama iuran insidental dan nominalnya.', type: 'error' });
      }

      const curPeriod = new Date().toISOString().slice(0, 7);
      const periodesPayload = isInsidental ? [curPeriod] : this.tunaiForm.periodes;
      const jenisPayload = isInsidental ? `Insidental: ${this.tunaiForm.nama_insidental.trim()}` : 'Wajib Bulanan';

      this.submitting = true;
      try {
        const res = await RtApi.call('iuran.recordTunai', {
          id_kk: this.tunaiForm.id_kk,
          periodes: periodesPayload,
          jenis_iuran: jenisPayload,
          nominal: Number(this.tunaiForm.nominal),
          metode_bayar: this.tunaiForm.metode_bayar,
          catatan: this.tunaiForm.catatan
        });

        const perText = isInsidental ? jenisPayload : this.tunaiForm.periodes.join(', ');
        if (res.kk?.no_wa) {
          this.lastReceiptWa = {
            nama: res.kk.nama_kk,
            info: `${perText} (${this.rp(res.total_nominal)})`,
            url: this.buildReceiptLink(res.kk, perText, res.total_nominal, this.tunaiForm.metode_bayar)
          };
        }

        this.tunaiForm.periodes = [];
        this.tunaiForm.nama_insidental = '';
        this.tunaiForm.catatan = '';
        this.$emit('toast', { message: 'Setoran tunai berhasil dicatat ke Kas RT!', type: 'info' });
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 4. TAMBAH / EDIT / BATAL KAS RT
    // =====================================
    initKasModal() {
      if (this.kasItem && this.kasItem.id_kas) {
        this.kasForm = {
          id_kas: this.kasItem.id_kas,
          tanggal: this.kasItem.tanggal || this.todayDateStr(),
          tipe: this.kasItem.tipe || 'Keluar',
          kategori: this.kasItem.kategori || 'Operasional',
          deskripsi: this.kasItem.deskripsi || '',
          nominal: this.kasItem.nominal || '',
          tampil_publik: true,
          nota_base64: '',
          nota_mime: '',
          nota_kb: 0,
          existing_nota_url: this.kasItem.nota_url || '',
          hapus_nota: false
        };
      } else {
        this.kasForm = {
          id_kas: '',
          tanggal: this.todayDateStr(),
          tipe: 'Keluar',
          kategori: 'Operasional',
          deskripsi: '',
          nominal: '',
          tampil_publik: true,
          nota_base64: '',
          nota_mime: '',
          nota_kb: 0,
          existing_nota_url: '',
          hapus_nota: false
        };
      }
    },

    async onSelectNota(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const comp = await RtApi.compressImage(file, 1000, 0.72);
        this.kasForm.nota_base64 = comp.base64;
        this.kasForm.nota_mime = comp.mime;
        this.kasForm.nota_kb = comp.sizeKb;
        this.kasForm.hapus_nota = false;
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      }
    },

    async submitKas() {
      if (!this.kasForm.deskripsi.trim() || Number(this.kasForm.nominal) <= 0) {
        return this.$emit('toast', { message: 'Deskripsi dan nominal (> 0) wajib diisi.', type: 'error' });
      }

      this.submitting = true;
      try {
        const isEdit = Boolean(this.kasForm.id_kas);
        const action = isEdit ? 'kas.update' : 'kas.create';
        const payload = {
          tanggal: this.kasForm.tanggal,
          tipe: this.kasForm.tipe,
          kategori: this.kasForm.kategori,
          deskripsi: this.kasForm.deskripsi.trim(),
          nominal: Number(this.kasForm.nominal),
          tampil_publik: this.kasForm.tampil_publik
        };
        if (isEdit) {
          payload.id_kas = this.kasForm.id_kas;
          payload.hapus_nota = this.kasForm.hapus_nota;
        }
        if (this.kasForm.nota_base64) {
          payload.nota_base64 = this.kasForm.nota_base64;
          payload.nota_mime = this.kasForm.nota_mime;
        }

        await RtApi.call(action, payload);
        this.$emit('toast', {
          message: isEdit ? 'Transaksi kas berhasil diperbarui.' : 'Transaksi kas berhasil disimpan.',
          type: 'info'
        });
        this.$emit('refresh');
        this.$emit('close');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    async submitCancelKas() {
      if (!this.cancelReason.trim()) {
        return this.$emit('toast', { message: 'Alasan pembatalan wajib diisi untuk jejak audit.', type: 'error' });
      }

      this.submitting = true;
      try {
        const res = await RtApi.call('kas.cancel', {
          id_kas: this.kasForm.id_kas,
          alasan: this.cancelReason.trim()
        });
        const extra = res.reverted_iuran_id ? ' (status iuran terkait ikut dibatalkan)' : '';
        this.$emit('toast', { message: `Transaksi kas dibatalkan${extra}.`, type: 'info' });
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
        <!-- Header Modal -->
        <div class="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <h3 class="text-sm font-bold text-slate-900">{{ modalTitle }}</h3>
          <button @click="$emit('close')" class="w-8 h-8 rounded-full bg-slate-200/70 text-slate-600 text-xs font-bold">✕</button>
        </div>

        <!-- Body Scrollable -->
        <div class="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          <div v-if="loading" class="py-10 text-center text-slate-400">Memuat data...</div>

          <!-- ========================================== -->
          <!-- MODAL 1: BAYAR & RIWAYAT IURAN WARGA       -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'bayar'">
            <div class="grid grid-cols-2 bg-slate-100 p-1 rounded-xl font-semibold">
              <button @click="bayarTab = 'form'"
                      :class="bayarTab === 'form' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Bayar Iuran</button>
              <button @click="bayarTab = 'riwayat'"
                      :class="bayarTab === 'riwayat' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Riwayat ({{ myRiwayat.length }})</button>
            </div>

            <div v-if="bayarTab === 'form'" class="space-y-3.5">
              <!-- Info Rekening & QRIS -->
              <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-1.5">
                <div class="flex justify-between items-start gap-2">
                  <div>
                    <p class="font-bold text-emerald-900">Tujuan Pembayaran</p>
                    <p class="text-emerald-800 mt-0.5">{{ myInfoBayar.info_rekening || config.info_rekening || 'Hubungi bendahara RT' }}</p>
                  </div>
                  <button v-if="myInfoBayar.info_rekening || config.info_rekening"
                          @click="copyText(myInfoBayar.info_rekening || config.info_rekening)"
                          class="px-2 py-1 rounded bg-white text-emerald-700 border border-emerald-200 font-semibold shrink-0">
                    Salin
                  </button>
                </div>
                <img v-if="myInfoBayar.qris_url || config.qris_url"
                     :src="myInfoBayar.qris_url || config.qris_url" alt="QRIS"
                     class="w-36 rounded-lg border border-emerald-200 bg-white p-1" />
              </div>

<!-- Pilihan Jenis Iuran -->
              <div class="grid grid-cols-2 gap-2">
                <button type="button" @click="bayarForm.mode = 'bulanan'"
                        :class="bayarForm.mode === 'bulanan' ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700 border-slate-300'"
                        class="py-2 rounded-xl border font-semibold">Wajib Bulanan</button>
                <button type="button" @click="bayarForm.mode = 'insidental'"
                        :class="bayarForm.mode === 'insidental' ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700 border-slate-300'"
                        class="py-2 rounded-xl border font-semibold">Insidental / Sumbangan</button>
              </div>

              <!-- Input Khusus Insidental -->
              <div v-if="bayarForm.mode === 'insidental'" class="space-y-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Keperluan / Nama Iuran</label>
                  <input v-model="bayarForm.nama_insidental" type="text" placeholder="Contoh: Patungan 17-an / Sumbangan Duka"
                         class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white" />
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Nominal (Rp)</label>
                  <input v-model.number="bayarForm.nominal_insidental" type="number" min="1000" placeholder="50000"
                         class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold" />
                </div>
              </div>
              
              <!-- Pilih Bulan (Support Rapel) -->
              <div>
                <p class="font-bold text-slate-700 mb-1.5">Pilih Bulan Iuran {{ tahun }} (Bisa Rapel)</p>
                <div class="grid grid-cols-4 gap-1.5">
                  <button v-for="m in bulanList" :key="m.k" type="button"
                          :disabled="myMonthStatusMap[m.k] === 'Lunas' || myMonthStatusMap[m.k] === 'Menunggu Verifikasi'"
                          @click="togglePeriode(bayarForm.periodes, m.k)"
                          :class="[
                            myMonthStatusMap[m.k] === 'Lunas' ? 'bg-emerald-100 text-emerald-700 border-emerald-200 cursor-not-allowed' :
                            myMonthStatusMap[m.k] === 'Menunggu Verifikasi' ? 'bg-amber-100 text-amber-700 border-amber-200 cursor-not-allowed' :
                            bayarForm.periodes.includes(tahun + '-' + m.k) ? 'bg-emerald-600 text-white border-emerald-600 font-bold' :
                            'bg-white text-slate-700 border-slate-300'
                          ]"
                          class="py-2 rounded-lg border text-center">
                    {{ m.l }}
                    <span v-if="myMonthStatusMap[m.k] === 'Lunas'" class="block text-[9px]">Lunas</span>
                    <span v-else-if="myMonthStatusMap[m.k] === 'Menunggu Verifikasi'" class="block text-[9px]">Proses</span>
                  </button>
                </div>
                <div v-if="bayarForm.periodes.length > 0" class="mt-2 p-2.5 rounded-lg bg-slate-100 flex justify-between font-bold text-slate-800">
                  <span>Total ({{ bayarForm.periodes.length }} bln)</span>
                  <span class="text-emerald-700">{{ rp(totalBayarWarga) }}</span>
                </div>
              </div>

              <!-- Metode Bayar -->
              <div class="grid grid-cols-2 gap-2">
                <button v-for="met in ['Transfer', 'QRIS']" :key="met" type="button"
                        @click="bayarForm.metode_bayar = met"
                        :class="bayarForm.metode_bayar === met ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'"
                        class="py-2 rounded-xl border font-semibold">
                  {{ met }}
                </button>
              </div>

              <!-- Upload Foto Bukti -->
              <div>
                <label class="block font-bold text-slate-700 mb-1">Foto Bukti Transfer / QRIS</label>
                <input type="file" accept="image/*,application/pdf" @change="onSelectBukti"
                       class="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 file:font-semibold" />
                <div v-if="bayarForm.bukti_base64" class="mt-2 flex items-center gap-3 p-2 bg-slate-50 rounded-xl border border-slate-200">
                  <img v-if="bayarForm.bukti_mime !== 'application/pdf'" :src="bayarForm.bukti_base64" class="w-14 h-14 object-cover rounded-lg border" />
                  <div class="text-[11px] text-slate-600">
                    <p class="font-semibold text-emerald-700">Siap diunggah</p>
                    <p>Ukuran terkompresi: ~{{ bayarForm.bukti_kb }} KB</p>
                  </div>
                </div>
              </div>

              <div>
                <label class="block font-bold text-slate-700 mb-1">Catatan (Opsional)</label>
                <input v-model="bayarForm.catatan" type="text" placeholder="Contoh: Transfer a.n. Ibu Sari"
                       class="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              </div>

              <button @click="submitBayarWarga" :disabled="submitting"
                      class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
                {{ submitting ? 'Mengunggah Bukti...' : 'Kirim Bukti Pembayaran' }}
              </button>
            </div>

            <!-- Sub-tab Riwayat Warga -->
            <div v-else class="space-y-2">
              <div v-if="myRiwayat.length === 0" class="py-8 text-center text-slate-400">Belum ada riwayat pembayaran.</div>
              <div v-for="r in myRiwayat" :key="r.id_iuran"
                   class="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
                <div class="flex justify-between items-center">
                  <span class="font-bold text-slate-800">{{ r.periode }} • {{ rp(r.nominal) }}</span>
                  <span :class="{
                          'bg-emerald-100 text-emerald-700': r.status === 'Lunas',
                          'bg-amber-100 text-amber-700': r.status === 'Menunggu Verifikasi',
                          'bg-rose-100 text-rose-700': r.status === 'Ditolak' || r.status === 'Dibatalkan'
                        }"
                        class="px-2 py-0.5 rounded-full text-[10px] font-bold">
                    {{ r.status }}
                  </span>
                </div>
                <p class="text-[11px] text-slate-500">{{ r.metode_bayar }} {{ r.verifikator ? '• Verif: ' + r.verifikator : '' }}</p>
                <p v-if="r.catatan" class="text-[11px] text-slate-600 italic">{{ r.catatan }}</p>
                <a v-if="r.bukti_url" :href="r.bukti_url" target="_blank" class="inline-block text-[11px] text-emerald-600 underline">Lihat Bukti</a>
              </div>
            </div>
          </template>

          <!-- ========================================== -->
          <!-- MODAL 2: VERIFIKASI BUKTI (BENDAHARA)      -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'verif'">
            <!-- Banner E-Kuitansi WA pasca-approval -->
            <div v-if="lastReceiptWa" class="p-3 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-2">
              <div>
                <p class="font-bold text-emerald-900">Lunas! Kirim E-Kuitansi WA?</p>
                <p class="text-[11px] text-emerald-800">{{ lastReceiptWa.nama }} • {{ lastReceiptWa.info }}</p>
              </div>
              <a :href="lastReceiptWa.url" target="_blank"
                 class="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold shrink-0">
                Kirim WA
              </a>
            </div>

            <div v-if="pendingItems.length === 0" class="py-10 text-center text-slate-400">
              Tidak ada bukti bayar yang menunggu verifikasi.
            </div>

            <div v-for="item in pendingItems" :key="item.id_iuran"
                 class="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-2.5 shadow-sm">
              <div class="flex justify-between items-start gap-2">
                <div>
                  <p class="font-bold text-sm text-slate-900">{{ item.nama_kk }}</p>
                  <p class="text-[11px] text-slate-500">{{ item.blok_rumah }} • {{ item.metode_bayar }}</p>
                </div>
                <div class="text-right">
                  <p class="font-bold text-emerald-700">{{ rp(item.nominal) }}</p>
                  <span class="text-[10px] font-semibold bg-slate-100 px-2 py-0.5 rounded">{{ item.periode }}</span>
                </div>
              </div>

              <p v-if="item.catatan" class="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg">{{ item.catatan }}</p>

              <a v-if="item.bukti_url" :href="item.bukti_url" target="_blank" class="block">
                <img :src="item.bukti_url" alt="Bukti Transfer"
                     class="w-full max-h-44 object-contain rounded-xl border border-slate-200 bg-slate-50" />
                <span class="block text-center text-[10px] text-emerald-600 mt-1 underline">Ketuk untuk perbesar foto</span>
              </a>

              <!-- Form Alasan Tolak -->
              <div v-if="rejectTargetId === item.id_iuran" class="space-y-2 pt-1">
                <input v-model="rejectReason" type="text" placeholder="Alasan penolakan (mis: bukti buram / nominal kurang)"
                       class="w-full px-3 py-2 rounded-lg border border-rose-300 text-xs focus:outline-none" />
                <div class="grid grid-cols-2 gap-2">
                  <button @click="rejectTargetId = ''; rejectReason = ''" class="py-2 rounded-lg bg-slate-100 text-slate-600 font-semibold">Batal</button>
                  <button @click="processVerify(item, 'Ditolak')" :disabled="submitting" class="py-2 rounded-lg bg-rose-600 text-white font-bold">Konfirmasi Tolak</button>
                </div>
              </div>

              <div v-else class="grid grid-cols-2 gap-2 pt-1">
                <button @click="rejectTargetId = item.id_iuran; rejectReason = ''" :disabled="submitting"
                        class="py-2 rounded-xl border border-rose-200 text-rose-600 font-bold">Tolak</button>
                <button @click="processVerify(item, 'Lunas')" :disabled="submitting"
                        class="py-2 rounded-xl bg-emerald-600 text-white font-bold">Setujui (Lunas)</button>
              </div>
            </div>
          </template>

          <!-- ========================================== -->
          <!-- MODAL 3: CATAT SETORAN TUNAI (BENDAHARA)   -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'tunai'">
            <div v-if="lastReceiptWa" class="p-3 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-2">
              <div>
                <p class="font-bold text-emerald-900">Tercatat! Kirim E-Kuitansi?</p>
                <p class="text-[11px] text-emerald-800">{{ lastReceiptWa.nama }} • {{ lastReceiptWa.info }}</p>
              </div>
              <a :href="lastReceiptWa.url" target="_blank"
                 class="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold shrink-0">
                Kirim WA
              </a>
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Cari & Pilih Kepala Keluarga</label>
              <input v-model="kkSearch" type="text" placeholder="Ketik nama atau blok..."
                     class="w-full px-3 py-2 rounded-xl border border-slate-300 mb-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              <select v-model="tunaiForm.id_kk" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                <option value="">-- Pilih Kepala Keluarga --</option>
                <option v-for="k in filteredKkList" :key="k.id_kk" :value="k.id_kk">
                  {{ k.blok_rumah }} — {{ k.nama_kk }}
                </option>
              </select>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button type="button" @click="tunaiForm.mode = 'bulanan'"
                      :class="tunaiForm.mode === 'bulanan' ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700 border-slate-300'"
                      class="py-2 rounded-xl border font-semibold">Wajib Bulanan</button>
              <button type="button" @click="tunaiForm.mode = 'insidental'"
                      :class="tunaiForm.mode === 'insidental' ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700 border-slate-300'"
                      class="py-2 rounded-xl border font-semibold">Insidental / Sumbangan</button>
            </div>

            <div v-if="tunaiForm.mode === 'insidental'">
              <label class="block font-bold text-slate-700 mb-1">Nama Iuran Insidental</label>
              <input v-model="tunaiForm.nama_insidental" type="text" placeholder="Contoh: Patungan 17-an / Kerja Bakti"
                     class="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>

            <div>
              <p class="font-bold text-slate-700 mb-1.5">Pilih Bulan {{ tahun }} (Bisa Rapel)</p>
              <div class="grid grid-cols-4 gap-1.5">
                <button v-for="m in bulanList" :key="m.k" type="button"
                        @click="togglePeriode(tunaiForm.periodes, m.k)"
                        :class="tunaiForm.periodes.includes(tahun + '-' + m.k) ? 'bg-emerald-600 text-white border-emerald-600 font-bold' : 'bg-white text-slate-700 border-slate-300'"
                        class="py-2 rounded-lg border">
                  {{ m.l }}
                </button>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-bold text-slate-700 mb-1">Nominal / Bulan (Rp)</label>
                <input v-model.number="tunaiForm.nominal" type="number" min="1000"
                       class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>
              <div>
                <label class="block font-bold text-slate-700 mb-1">Metode</label>
                <select v-model="tunaiForm.metode_bayar" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                  <option value="Tunai">Tunai</option>
                  <option value="Transfer">Transfer</option>
                  <option value="QRIS">QRIS</option>
                </select>
              </div>
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Catatan (Opsional)</label>
              <input v-model="tunaiForm.catatan" type="text" placeholder="Contoh: Titip saat rapat RT"
                     class="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>

            <div v-if="tunaiForm.periodes.length > 0" class="p-2.5 rounded-xl bg-slate-100 flex justify-between font-bold">
              <span>Total Masuk Kas ({{ tunaiForm.periodes.length }} bln)</span>
              <span class="text-emerald-700">{{ rp(totalBayarTunai) }}</span>
            </div>

            <button @click="submitTunai" :disabled="submitting"
                    class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
              {{ submitting ? 'Menyimpan...' : 'Simpan Lunas & Masuk Kas RT' }}
            </button>
          </template>

          <!-- ========================================== -->
          <!-- MODAL 4: TAMBAH / EDIT / BATAL KAS RT      -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'kas'">
            <div class="grid grid-cols-2 gap-2">
              <button type="button" @click="kasForm.tipe = 'Keluar'"
                      :class="kasForm.tipe === 'Keluar' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-300'"
                      class="py-2.5 rounded-xl border font-bold">Kas Keluar (-)</button>
              <button type="button" @click="kasForm.tipe = 'Masuk'"
                      :class="kasForm.tipe === 'Masuk' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'"
                      class="py-2.5 rounded-xl border font-bold">Kas Masuk (+)</button>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-bold text-slate-700 mb-1">Tanggal</label>
                <input v-model="kasForm.tanggal" type="date" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>
              <div>
                <label class="block font-bold text-slate-700 mb-1">Kategori</label>
                <select v-model="kasForm.kategori" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                  <option v-for="kat in kategoriKasList" :key="kat" :value="kat">{{ kat }}</option>
                </select>
              </div>
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Nominal (Rp)</label>
              <input v-model.number="kasForm.nominal" type="number" min="1" placeholder="50000"
                     class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold" />
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Deskripsi Transaksi</label>
              <textarea v-model="kasForm.deskripsi" rows="2" placeholder="Contoh: Beli 3 lampu LED jalan Gang 2"
                        class="w-full px-3 py-2 rounded-xl border border-slate-300"></textarea>
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Foto Struk / Nota (Opsional)</label>
              <input type="file" accept="image/*,application/pdf" @change="onSelectNota"
                     class="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold" />
              <div v-if="kasForm.nota_base64" class="mt-2 flex items-center gap-2 p-2 bg-slate-50 rounded-xl border">
                <img v-if="kasForm.nota_mime !== 'application/pdf'" :src="kasForm.nota_base64" class="w-12 h-12 object-cover rounded" />
                <span class="text-[11px] text-emerald-700 font-semibold">Nota baru siap (~{{ kasForm.nota_kb }} KB)</span>
              </div>
              <div v-else-if="kasForm.existing_nota_url && !kasForm.hapus_nota" class="mt-1.5 flex items-center justify-between text-[11px]">
                <a :href="kasForm.existing_nota_url" target="_blank" class="text-emerald-600 underline">Lihat nota saat ini</a>
                <button type="button" @click="kasForm.hapus_nota = true" class="text-rose-600 font-semibold">Hapus Nota</button>
              </div>
            </div>

            <label class="flex items-center gap-2 text-slate-700">
              <input v-model="kasForm.tampil_publik" type="checkbox" class="rounded text-emerald-600" />
              <span>Tampilkan di laporan transparansi warga</span>
            </label>

            <button @click="submitKas" :disabled="submitting"
                    class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
              {{ submitting ? 'Menyimpan...' : (kasForm.id_kas ? 'Simpan Perubahan' : 'Simpan Transaksi Kas') }}
            </button>

            <!-- Opsi Batalkan Transaksi (Hanya muncul saat mode Edit) -->
            <div v-if="kasForm.id_kas" class="pt-3 border-t border-slate-200">
              <button v-if="!showCancelBox" @click="showCancelBox = true" type="button"
                      class="w-full py-2.5 rounded-xl border border-rose-300 text-rose-600 font-bold">
                Batalkan Transaksi Ini (Soft-Cancel)
              </button>
              <div v-else class="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                <p class="font-bold text-rose-800">Konfirmasi Pembatalan Kas</p>
                <p class="text-[11px] text-rose-700">Saldo akan otomatis terkoreksi. Jika berasal dari iuran warga, status iuran terkait juga akan dibatalkan.</p>
                <input v-model="cancelReason" type="text" placeholder="Tulis alasan pembatalan (wajib)"
                       class="w-full px-3 py-2 rounded-lg border border-rose-300 bg-white" />
                <div class="grid grid-cols-2 gap-2">
                  <button type="button" @click="showCancelBox = false" class="py-2 rounded-lg bg-white border text-slate-600 font-semibold">Kembali</button>
                  <button type="button" @click="submitCancelKas" :disabled="submitting" class="py-2 rounded-lg bg-rose-600 text-white font-bold">Ya, Batalkan</button>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  `
};