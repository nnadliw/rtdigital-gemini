window.SuratKeluargaModals = {
  props: {
    activeModal: { type: String, default: '' }, // 'keluarga' | 'surat' | 'surat-admin'
    user: { type: Object, default: null },
    config: { type: Object, default: () => ({}) }
  },
  emits: ['close', 'switch-modal', 'refresh', 'toast'],

  data() {
    return {
      loading: false,
      submitting: false,

      hubunganList: ['Kepala Keluarga', 'Istri', 'Anak', 'Orang Tua', 'Menantu', 'Cucu', 'Famili Lain'],
      agamaList: ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya'],
      perkawinanList: ['Belum Kawin', 'Kawin', 'Cerai Hidup', 'Cerai Mati'],
      jenisSuratList: [
        'KTP Baru / Perpanjang',
        'Kartu Keluarga (KK)',
        'Kelahiran Baru / Lama',
        'Kematian / Keterangan Waris',
        'Pindah Keluar / Masuk',
        'Ijin Keramaian',
        'Keterangan Keluarga Ekonomi Lemah',
        'Ijin Usaha / IMB',
        'Keterangan Tempat Tinggal / Domisili',
        'Nikah / Talak / Rujuk / Cerai',
        'Keterangan Belum Menikah',
        'Pensiunan / Taspen / Asabri / Astek',
        'Keterangan Belum Mempunyai Rumah',
        'Keterangan Kelakuan Baik / SKCK',
        'Wesel Paket Berharga',
        'KIDS / KIPEM / KARNOP / KIK',
        'Akta Tanah / Pertanahan / SPPT / PBB',
        'Lain-lain'
      ],

      // 1. State Anggota Keluarga
      anggotaList: [],
      showAnggotaForm: false,
      anggotaForm: {
        id_warga: '',
        nik: '',
        nama_lengkap: '',
        hubungan_kk: 'Kepala Keluarga',
        jenis_kelamin: 'L',
        tempat_lahir: '',
        tgl_lahir: '',
        status_perkawinan: 'Kawin',
        agama: 'Islam',
        pekerjaan: '',
        status_warga: 'Aktif'
      },

      // 2. State Surat Warga
      suratTab: 'ajukan', // 'ajukan' | 'riwayat'
      mySuratList: [],
      suratForm: {
        id_warga: '',
        jenis_surat: 'KTP Baru / Perpanjang',
        keperluan_detail: ''
      },

      // 3. State Proses Surat (Admin/Sekretaris)
      adminFilter: 'Diajukan', // 'Diajukan' | ''
      adminSuratList: [],
      rejectId: '',
      rejectReason: '',
      lastApprovedWa: null // { nama, nomor, pdfUrl, waUrl }
    };
  },

  computed: {
    modalTitle() {
      const map = {
        keluarga: 'Data Anggota Keluarga',
        surat: 'Minta Surat Pengantar',
        'surat-admin': 'Proses Surat Pengantar'
      };
      return map[this.activeModal] || '';
    },

    anggotaAktif() {
      return this.anggotaList.filter((a) => String(a.status_warga).toLowerCase() === 'aktif');
    }
  },

  watch: {
    activeModal(val) {
      this.rejectId = '';
      this.rejectReason = '';
      this.lastApprovedWa = null;
      this.showAnggotaForm = false;

      if (val === 'keluarga') this.loadAnggota();
      else if (val === 'surat') this.initSuratWarga();
      else if (val === 'surat-admin') this.loadSuratAdmin();
    }
  },

  methods: {
    // =====================================
    // 1. DATA ANGGOTA KELUARGA
    // =====================================
    async loadAnggota() {
      this.loading = true;
      try {
        const res = await RtApi.call('warga.anggotaList', { id_kk: this.user?.id_kk || '' });
        this.anggotaList = res || [];
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    openNewAnggota() {
      this.anggotaForm = {
        id_warga: '',
        nik: '',
        nama_lengkap: this.anggotaList.length === 0 ? (this.user?.nama_kk || '') : '',
        hubungan_kk: this.anggotaList.length === 0 ? 'Kepala Keluarga' : 'Istri',
        jenis_kelamin: 'L',
        tempat_lahir: '',
        tgl_lahir: '',
        status_perkawinan: 'Kawin',
        agama: 'Islam',
        pekerjaan: '',
        status_warga: 'Aktif'
      };
      this.showAnggotaForm = true;
    },

    openEditAnggota(item) {
      this.anggotaForm = {
        id_warga: item.id_warga,
        nik: item.nik || '',
        nama_lengkap: item.nama_lengkap || '',
        hubungan_kk: item.hubungan_kk || 'Kepala Keluarga',
        jenis_kelamin: item.jenis_kelamin || 'L',
        tempat_lahir: item.tempat_lahir || '',
        tgl_lahir: item.tgl_lahir || '',
        status_perkawinan: item.status_perkawinan || 'Kawin',
        agama: item.agama || 'Islam',
        pekerjaan: item.pekerjaan || '',
        status_warga: item.status_warga || 'Aktif'
      };
      this.showAnggotaForm = true;
    },

    async submitAnggota() {
      const nikClean = String(this.anggotaForm.nik || '').replace(/\D/g, '');
      if (!this.anggotaForm.nama_lengkap.trim()) {
        return this.$emit('toast', { message: 'Nama lengkap wajib diisi.', type: 'error' });
      }
      if (nikClean && nikClean.length !== 16) {
        return this.$emit('toast', { message: 'NIK harus 16 digit angka (atau kosongkan dulu).', type: 'error' });
      }

      this.submitting = true;
      try {
        await RtApi.call('warga.saveAnggota', {
          ...this.anggotaForm,
          id_kk: this.user?.id_kk,
          nik: nikClean
        });
        this.$emit('toast', {
          message: this.anggotaForm.id_warga ? 'Data anggota diperbarui.' : 'Anggota keluarga ditambahkan.',
          type: 'info'
        });
        this.showAnggotaForm = false;
        await this.loadAnggota();
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 2. MINTA SURAT PENGANTAR (WARGA)
    // =====================================
    async initSuratWarga() {
      this.suratTab = 'ajukan';
      this.suratForm = {
        id_warga: '',
        jenis_surat: 'KTP Baru / Perpanjang',
        keperluan_detail: ''
      };
      this.loading = true;
      try {
        const [anggota, riwayat] = await Promise.all([
          RtApi.call('warga.anggotaList', { id_kk: this.user?.id_kk || '' }),
          RtApi.call('surat.myList')
        ]);
        this.anggotaList = anggota || [];
        this.mySuratList = riwayat || [];
        if (this.anggotaAktif.length > 0) {
          this.suratForm.id_warga = this.anggotaAktif[0].id_warga;
        }
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    async submitAjukanSurat() {
      if (!this.suratForm.id_warga) {
        return this.$emit('toast', { message: 'Pilih nama anggota keluarga terlebih dahulu.', type: 'error' });
      }
      if (!this.suratForm.keperluan_detail.trim()) {
        return this.$emit('toast', { message: 'Isi rincian keperluan surat.', type: 'error' });
      }

      this.submitting = true;
      try {
        await RtApi.call('surat.ajukan', {
          id_warga: this.suratForm.id_warga,
          jenis_surat: this.suratForm.jenis_surat,
          keperluan_detail: this.suratForm.keperluan_detail.trim()
        });
        this.$emit('toast', { message: 'Pengajuan surat terkirim! Menunggu persetujuan pengurus.', type: 'info' });
        this.suratForm.keperluan_detail = '';
        this.mySuratList = await RtApi.call('surat.myList');
        this.suratTab = 'riwayat';
        this.$emit('refresh');
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.submitting = false;
      }
    },

    // =====================================
    // 3. PROSES SURAT (ADMIN / SEKRETARIS)
    // =====================================
    async loadSuratAdmin() {
      this.loading = true;
      try {
        const payload = this.adminFilter ? { status: this.adminFilter } : {};
        this.adminSuratList = (await RtApi.call('surat.listAdmin', payload)) || [];
      } catch (err) {
        this.$emit('toast', { message: err.message, type: 'error' });
      } finally {
        this.loading = false;
      }
    },

    buildSuratWaLink(phone, namaKk, namaWarga, jenisSurat, nomorSurat, pdfUrl) {
      const rt = this.config.nama_rt || 'RT';
      const teks =
        `*SURAT PENGANTAR ${rt.toUpperCase()}*\n` +
        `Yth. Bapak/Ibu *${namaKk}*,\n\n` +
        `Pengajuan surat pengantar untuk *${namaWarga}* telah *DISETUJUI*:\n` +
        `• Nomor : ${nomorSurat}\n` +
        `• Jenis : ${jenisSurat}\n\n` +
        `Silakan unduh & cetak file PDF resminya di sini:\n${pdfUrl}\n\n` +
        `Terima kasih.`;
      return RtApi.buildWaLink(phone, teks);
    },

    async processSurat(item, keputusan) {
      if (keputusan === 'Ditolak' && !this.rejectReason.trim()) {
        return this.$emit('toast', { message: 'Tulis alasan penolakan terlebih dahulu.', type: 'error' });
      }

      this.submitting = true;
      try {
        const res = await RtApi.call('surat.process', {
          id_surat: item.id_surat,
          keputusan,
          alasan_tolak: keputusan === 'Ditolak' ? this.rejectReason.trim() : ''
        });

        this.rejectId = '';
        this.rejectReason = '';

        if (keputusan === 'Disetujui') {
          this.lastApprovedWa = {
            nama: item.nama_warga,
            nomor: res.nomor_surat,
            pdfUrl: res.pdf_view_url,
            waUrl: res.kk?.no_wa
              ? this.buildSuratWaLink(
                  res.kk.no_wa,
                  res.kk.nama_kk || item.nama_kk,
                  item.nama_warga,
                  item.jenis_surat,
                  res.nomor_surat,
                  res.pdf_view_url
                )
              : ''
          };
        }

        this.$emit('toast', {
          message: keputusan === 'Disetujui'
            ? `Surat disetujui! Nomor: ${res.nomor_surat}`
            : 'Pengajuan surat ditolak.',
          type: 'info'
        });

        await this.loadSuratAdmin();
        this.$emit('refresh');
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

        <div class="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          <div v-if="loading" class="py-10 text-center text-slate-400">Memuat data...</div>

          <!-- ========================================== -->
          <!-- MODAL 1: DATA ANGGOTA KELUARGA             -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'keluarga'">
            <div v-if="!showAnggotaForm" class="space-y-3">
              <div class="flex items-center justify-between">
                <p class="text-slate-500">Data ini dipakai otomatis saat membuat Surat Pengantar.</p>
                <button @click="openNewAnggota()" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold shrink-0">
                  + Tambah
                </button>
              </div>

              <div v-if="anggotaList.length === 0" class="py-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 text-slate-400">
                Belum ada data anggota keluarga.<br />Klik <b>+ Tambah</b> untuk mengisi.
              </div>

              <div v-for="a in anggotaList" :key="a.id_warga"
                   class="p-3.5 rounded-2xl border border-slate-200 bg-white flex justify-between items-start gap-2">
                <div class="space-y-0.5">
                  <div class="flex items-center gap-1.5">
                    <p class="font-bold text-sm text-slate-900">{{ a.nama_lengkap }}</p>
                    <span class="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">{{ a.hubungan_kk }}</span>
                  </div>
                  <p class="text-[11px] text-slate-500">NIK: {{ a.nik || '-' }} • {{ a.jenis_kelamin === 'P' ? 'Perempuan' : 'Laki-laki' }}</p>
                  <p class="text-[11px] text-slate-500">{{ a.tempat_lahir || '-' }}, {{ a.tgl_lahir || '-' }} • {{ a.status_perkawinan || '-' }}</p>
                  <p class="text-[11px] text-slate-400">{{ a.agama || '-' }} • {{ a.pekerjaan || '-' }}</p>
                </div>
                <button @click="openEditAnggota(a)" class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold shrink-0">
                  Edit
                </button>
              </div>
            </div>

            <!-- Form Tambah / Edit Anggota -->
            <form v-else @submit.prevent="submitAnggota" class="space-y-3">
              <div class="flex items-center justify-between pb-2 border-b border-slate-100">
                <p class="font-bold text-slate-800">{{ anggotaForm.id_warga ? 'Edit Anggota' : 'Tambah Anggota Baru' }}</p>
                <button type="button" @click="showAnggotaForm = false" class="text-slate-500 underline">Kembali</button>
              </div>

              <div>
                <label class="block font-bold text-slate-700 mb-1">Nama Lengkap (sesuai KTP/KK)</label>
                <input v-model="anggotaForm.nama_lengkap" type="text" required class="w-full px-3 py-2 rounded-xl border border-slate-300" />
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">NIK (16 Digit)</label>
                  <input v-model="anggotaForm.nik" type="text" inputmode="numeric" maxlength="16" placeholder="3515..."
                         class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Hubungan di KK</label>
                  <select v-model="anggotaForm.hubungan_kk" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option v-for="h in hubunganList" :key="h" :value="h">{{ h }}</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Jenis Kelamin</label>
                  <select v-model="anggotaForm.jenis_kelamin" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Status Perkawinan</label>
                  <select v-model="anggotaForm.status_perkawinan" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option v-for="s in perkawinanList" :key="s" :value="s">{{ s }}</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Tempat Lahir</label>
                  <input v-model="anggotaForm.tempat_lahir" type="text" placeholder="Sidoarjo"
                         class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Tanggal Lahir</label>
                  <input v-model="anggotaForm.tgl_lahir" type="date" class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Agama</label>
                  <select v-model="anggotaForm.agama" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option v-for="ag in agamaList" :key="ag" :value="ag">{{ ag }}</option>
                  </select>
                </div>
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Pekerjaan</label>
                  <input v-model="anggotaForm.pekerjaan" type="text" placeholder="Karyawan / Wiraswasta"
                         class="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>

              <div v-if="anggotaForm.id_warga">
                <label class="block font-bold text-slate-700 mb-1">Status Warga</label>
                <select v-model="anggotaForm.status_warga" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                  <option value="Aktif">Aktif</option>
                  <option value="Pindah">Pindah</option>
                  <option value="Meninggal">Meninggal</option>
                </select>
              </div>

              <button type="submit" :disabled="submitting"
                      class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
                {{ submitting ? 'Menyimpan...' : 'Simpan Data Anggota' }}
              </button>
            </form>
          </template>

          <!-- ========================================== -->
          <!-- MODAL 2: MINTA SURAT PENGANTAR (WARGA)     -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'surat'">
            <div class="grid grid-cols-2 bg-slate-100 p-1 rounded-xl font-semibold">
              <button @click="suratTab = 'ajukan'"
                      :class="suratTab === 'ajukan' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Buat Pengajuan</button>
              <button @click="suratTab = 'riwayat'"
                      :class="suratTab === 'riwayat' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Riwayat ({{ mySuratList.length }})</button>
            </div>

            <div v-if="suratTab === 'ajukan'" class="space-y-3">
              <div v-if="anggotaAktif.length === 0" class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-2">
                <p class="font-bold text-amber-900">Data Keluarga Belum Diisi</p>
                <p class="text-amber-800">Isi minimal 1 data anggota keluarga dulu agar biodata di surat pengantar terisi otomatis.</p>
                <button @click="$emit('switch-modal', 'keluarga')"
                        class="px-4 py-2 rounded-xl bg-amber-600 text-white font-bold">
                  Isi Data Keluarga Sekarang
                </button>
              </div>

              <form v-else @submit.prevent="submitAjukanSurat" class="space-y-3">
                <div>
                  <label class="block font-bold text-slate-700 mb-1">Untuk Anggota Keluarga</label>
                  <select v-model="suratForm.id_warga" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                    <option v-for="a in anggotaAktif" :key="a.id_warga" :value="a.id_warga">
                      {{ a.nama_lengkap }} ({{ a.hubungan_kk }})
                    </option>
                  </select>
                </div>

                <div>
                  <label class="block font-bold text-slate-700 mb-1">Jenis Surat Pengantar</label>
                  <select v-model="suratForm.jenis_surat" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                    <option v-for="j in jenisSuratList" :key="j" :value="j">{{ j }}</option>
                  </select>
                </div>

                <div>
                  <label class="block font-bold text-slate-700 mb-1">Rincian Keperluan / Tujuan</label>
                  <textarea v-model="suratForm.keperluan_detail" rows="3" required
                            placeholder="Contoh: Pengurusan perpanjangan KTP di Kecamatan Sukodono"
                            class="w-full px-3 py-2 rounded-xl border border-slate-300"></textarea>
                </div>

                <button type="submit" :disabled="submitting"
                        class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
                  {{ submitting ? 'Mengirim Pengajuan...' : 'Ajukan Surat Pengantar' }}
                </button>
              </form>
            </div>

            <!-- Sub-tab Riwayat Surat Warga -->
            <div v-else class="space-y-2.5">
              <div v-if="mySuratList.length === 0" class="py-8 text-center text-slate-400">Belum ada riwayat pengajuan surat.</div>
              <div v-for="s in mySuratList" :key="s.id_surat"
                   class="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-1.5">
                <div class="flex justify-between items-start gap-2">
                  <div>
                    <p class="font-bold text-slate-900">{{ s.jenis_surat }}</p>
                    <p class="text-[11px] text-slate-500">Pemohon: <b>{{ s.nama_warga }}</b></p>
                  </div>
                  <span :class="{
                          'bg-emerald-100 text-emerald-700': s.status === 'Disetujui',
                          'bg-amber-100 text-amber-700': s.status === 'Diajukan',
                          'bg-rose-100 text-rose-700': s.status === 'Ditolak'
                        }"
                        class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0">
                    {{ s.status }}
                  </span>
                </div>

                <p class="text-[11px] text-slate-600">{{ s.keperluan_detail }}</p>
                <p v-if="s.nomor_surat" class="text-[11px] font-semibold text-emerald-700">No: {{ s.nomor_surat }}</p>
                <p v-if="s.alasan_tolak" class="text-[11px] text-rose-600 bg-rose-50 p-2 rounded-lg">Alasan ditolak: {{ s.alasan_tolak }}</p>

                <div v-if="s.status === 'Disetujui' && s.pdf_view_url" class="grid grid-cols-2 gap-2 pt-1.5">
                  <a :href="s.pdf_view_url" target="_blank"
                     class="py-2 rounded-xl border border-emerald-200 text-emerald-700 font-bold text-center">Lihat PDF</a>
                  <a :href="s.pdf_download_url" target="_blank"
                     class="py-2 rounded-xl bg-emerald-600 text-white font-bold text-center">Unduh PDF</a>
                </div>
              </div>
            </div>
          </template>

          <!-- ========================================== -->
          <!-- MODAL 3: PROSES SURAT (ADMIN / SEKRETARIS) -->
          <!-- ========================================== -->
          <template v-else-if="activeModal === 'surat-admin'">
            <div class="grid grid-cols-2 bg-slate-100 p-1 rounded-xl font-semibold">
              <button @click="adminFilter = 'Diajukan'; loadSuratAdmin()"
                      :class="adminFilter === 'Diajukan' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Antrean Baru</button>
              <button @click="adminFilter = ''; loadSuratAdmin()"
                      :class="adminFilter === '' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'"
                      class="py-2 rounded-lg">Semua Arsip</button>
            </div>

            <!-- Banner Kirim PDF via WA pasca-approval -->
            <div v-if="lastApprovedWa" class="p-3 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2">
              <div>
                <p class="font-bold text-emerald-900">PDF Surat Siap! ({{ lastApprovedWa.nomor }})</p>
                <p class="text-[11px] text-emerald-800">Pemohon: {{ lastApprovedWa.nama }}</p>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <a :href="lastApprovedWa.pdfUrl" target="_blank"
                   class="py-2 rounded-lg bg-white border border-emerald-300 text-emerald-700 font-bold text-center">Buka PDF</a>
                <a v-if="lastApprovedWa.waUrl" :href="lastApprovedWa.waUrl" target="_blank"
                   class="py-2 rounded-lg bg-emerald-600 text-white font-bold text-center">Kirim ke WA</a>
              </div>
            </div>

            <div v-if="adminSuratList.length === 0" class="py-10 text-center text-slate-400">
              {{ adminFilter === 'Diajukan' ? 'Tidak ada antrean pengajuan surat.' : 'Belum ada arsip surat.' }}
            </div>

            <div v-for="s in adminSuratList" :key="s.id_surat"
                 class="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-2 shadow-sm">
              <div class="flex justify-between items-start gap-2">
                <div>
                  <p class="font-bold text-sm text-slate-900">{{ s.nama_warga }}</p>
                  <p class="text-[11px] text-slate-500">{{ s.blok_rumah }} • KK: {{ s.nama_kk }}</p>
                  <p class="text-[11px] text-slate-500">NIK: {{ s.nik || '-' }}</p>
                </div>
                <span :class="{
                        'bg-emerald-100 text-emerald-700': s.status === 'Disetujui',
                        'bg-amber-100 text-amber-700': s.status === 'Diajukan',
                        'bg-rose-100 text-rose-700': s.status === 'Ditolak'
                      }"
                      class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0">
                  {{ s.status }}
                </span>
              </div>

              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-0.5">
                <p class="font-bold text-slate-800">{{ s.jenis_surat }}</p>
                <p class="text-slate-600">{{ s.keperluan_detail }}</p>
                <p v-if="s.nomor_surat" class="text-[11px] font-semibold text-emerald-700 pt-1">No: {{ s.nomor_surat }}</p>
              </div>

              <!-- Aksi jika masih Diajukan -->
              <template v-if="s.status === 'Diajukan'">
                <div v-if="rejectId === s.id_surat" class="space-y-2">
                  <input v-model="rejectReason" type="text" placeholder="Alasan penolakan (mis: NIK belum lengkap)"
                         class="w-full px-3 py-2 rounded-lg border border-rose-300" />
                  <div class="grid grid-cols-2 gap-2">
                    <button @click="rejectId = ''; rejectReason = ''" class="py-2 rounded-lg bg-slate-100 text-slate-600 font-semibold">Batal</button>
                    <button @click="processSurat(s, 'Ditolak')" :disabled="submitting" class="py-2 rounded-lg bg-rose-600 text-white font-bold">Konfirmasi Tolak</button>
                  </div>
                </div>
                <div v-else class="grid grid-cols-2 gap-2">
                  <button @click="rejectId = s.id_surat; rejectReason = ''" :disabled="submitting"
                          class="py-2 rounded-xl border border-rose-200 text-rose-600 font-bold">Tolak</button>
                  <button @click="processSurat(s, 'Disetujui')" :disabled="submitting"
                          class="py-2 rounded-xl bg-emerald-600 text-white font-bold">
                    {{ submitting ? 'Membuat PDF...' : 'Setujui & Buat PDF' }}
                  </button>
                </div>
              </template>

              <!-- Aksi jika sudah Disetujui -->
              <div v-else-if="s.status === 'Disetujui' && s.pdf_view_url" class="grid grid-cols-2 gap-2">
                <a :href="s.pdf_view_url" target="_blank"
                   class="py-2 rounded-xl border border-emerald-200 text-emerald-700 font-bold text-center">Lihat PDF</a>
                <a v-if="s.no_wa"
                   :href="buildSuratWaLink(s.no_wa, s.nama_kk, s.nama_warga, s.jenis_surat, s.nomor_surat, s.pdf_view_url)"
                   target="_blank"
                   class="py-2 rounded-xl bg-emerald-600 text-white font-bold text-center">Kirim ke WA</a>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  `
};