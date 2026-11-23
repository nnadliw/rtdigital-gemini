window.LaporModals = {
    props: {
        activeModal: { type: String, default: '' }, // 'lapor-baru' | 'lapor-list'
        user: { type: Object, default: null }
    },
    emits: ['close', 'refresh', 'toast'],

    data() {
        return {
            loading: false,
            submitting: false,
            kategoriList: [
                'Lampu Jalan / Fasilitas',
                'Kebersihan / Selokan',
                'Keamanan / Ketertiban',
                'Lapor Tamu 1x24 Jam',
                'Lainnya'
            ],
            form: {
                kategori: 'Lampu Jalan / Fasilitas',
                judul: '',
                deskripsi: '',
                foto_base64: '',
                foto_mime: '',
                foto_kb: 0
            },
            items: [],
            filterStatus: '',
            editId: '',
            editStatus: 'Diproses',
            editTanggapan: ''
        };
    },

    computed: {
        isPengurus() {
            return this.user && ['ADMIN', 'SEKRETARIS', 'BENDAHARA'].includes(this.user.role);
        },
        modalTitle() {
            if (this.activeModal === 'lapor-baru') return 'Buat Laporan Warga';
            return this.isPengurus ? 'Daftar Laporan Masuk' : 'Riwayat Laporan Saya';
        }
    },

    watch: {
        activeModal(val) {
            this.editId = '';
            this.editTanggapan = '';
            if (val === 'lapor-baru') {
                this.form = {
                    kategori: 'Lampu Jalan / Fasilitas',
                    judul: '',
                    deskripsi: '',
                    foto_base64: '',
                    foto_mime: '',
                    foto_kb: 0
                };
            } else if (val === 'lapor-list') {
                this.loadList();
            }
        }
    },

    methods: {
        async onSelectFoto(e) {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
                const comp = await RtApi.compressImage(file, 1000, 0.72);
                this.form.foto_base64 = comp.base64;
                this.form.foto_mime = comp.mime;
                this.form.foto_kb = comp.sizeKb;
            } catch (err) {
                this.$emit('toast', { message: err.message, type: 'error' });
            }
        },

        async submitLapor() {
            if (!this.form.judul.trim() || !this.form.deskripsi.trim()) {
                return this.$emit('toast', { message: 'Judul dan keterangan wajib diisi.', type: 'error' });
            }
            this.submitting = true;
            try {
                await RtApi.call('lapor.create', {
                    kategori: this.form.kategori,
                    judul: this.form.judul.trim(),
                    deskripsi: this.form.deskripsi.trim(),
                    foto_base64: this.form.foto_base64,
                    foto_mime: this.form.foto_mime
                });
                this.$emit('toast', { message: 'Laporan berhasil dikirim ke pengurus RT.', type: 'info' });
                this.$emit('refresh');
                this.$emit('close');
            } catch (err) {
                this.$emit('toast', { message: err.message, type: 'error' });
            } finally {
                this.submitting = false;
            }
        },

        async loadList() {
            this.loading = true;
            try {
                const payload = this.filterStatus ? { status: this.filterStatus } : {};
                this.items = (await RtApi.call('lapor.list', payload)) || [];
            } catch (err) {
                this.$emit('toast', { message: err.message, type: 'error' });
            } finally {
                this.loading = false;
            }
        },

        openUpdate(item) {
            this.editId = item.id_laporan;
            this.editStatus = item.status === 'Baru' ? 'Diproses' : item.status;
            this.editTanggapan = item.tanggapan || '';
        },

        async submitUpdate(item) {
            this.submitting = true;
            try {
                await RtApi.call('lapor.updateStatus', {
                    id_laporan: item.id_laporan,
                    status: this.editStatus,
                    tanggapan: this.editTanggapan.trim()
                });
                this.$emit('toast', { message: 'Status laporan diperbarui.', type: 'info' });
                this.editId = '';
                await this.loadList();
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
        <div class="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <h3 class="text-sm font-bold text-slate-900">{{ modalTitle }}</h3>
          <button @click="$emit('close')" class="w-8 h-8 rounded-full bg-slate-200/70 text-slate-600 inline-flex items-center justify-center">
            <i class="ti ti-x text-base"></i>
          </button>
        </div>

        <div class="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          <!-- MODAL 1: BUAT LAPORAN -->
          <form v-if="activeModal === 'lapor-baru'" @submit.prevent="submitLapor" class="space-y-3">
            <div>
              <label class="block font-bold text-slate-700 mb-1">Kategori Laporan</label>
              <select v-model="form.kategori" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                <option v-for="k in kategoriList" :key="k" :value="k">{{ k }}</option>
              </select>
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Judul Singkat</label>
              <input v-model="form.judul" type="text" required
                     :placeholder="form.kategori === 'Lapor Tamu 1x24 Jam' ? 'Contoh: Tamu menginap 2 hari a.n. Budi' : 'Contoh: Lampu PJU Gang 3 mati'"
                     class="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Keterangan / Lokasi Detail</label>
              <textarea v-model="form.deskripsi" rows="3" required
                        placeholder="Jelaskan lokasi, kondisi, atau identitas tamu (jika lapor tamu)..."
                        class="w-full px-3 py-2 rounded-xl border border-slate-300"></textarea>
            </div>

            <div>
              <label class="block font-bold text-slate-700 mb-1">Foto Pendukung / KTP Tamu (Opsional)</label>
              <input type="file" accept="image/*" @change="onSelectFoto"
                     class="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 file:font-semibold" />
              <div v-if="form.foto_base64" class="mt-2 flex items-center gap-3 p-2 bg-slate-50 rounded-xl border">
                <img :src="form.foto_base64" class="w-14 h-14 object-cover rounded-lg border" />
                <span class="text-[11px] text-emerald-700 font-semibold">Foto siap (~{{ form.foto_kb }} KB)</span>
              </div>
            </div>

            <button type="submit" :disabled="submitting"
                    class="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-60">
              {{ submitting ? 'Mengirim Laporan...' : 'Kirim Laporan' }}
            </button>
          </form>

          <!-- MODAL 2: DAFTAR LAPORAN -->
          <template v-else-if="activeModal === 'lapor-list'">
            <div class="flex gap-1.5 overflow-x-auto pb-1">
              <button v-for="st in ['', 'Baru', 'Diproses', 'Selesai']" :key="st"
                      @click="filterStatus = st; loadList()"
                      :class="filterStatus === st ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'"
                      class="px-3 py-1.5 rounded-lg font-semibold shrink-0">
                {{ st || 'Semua' }}
              </button>
            </div>

            <div v-if="loading" class="py-10 text-center text-slate-400">Memuat laporan...</div>
            <div v-else-if="items.length === 0" class="py-10 text-center text-slate-400">Belum ada laporan.</div>

            <div v-for="item in items" :key="item.id_laporan"
                 class="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-2 shadow-sm">
              <div class="flex justify-between items-start gap-2">
                <div>
                  <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">{{ item.kategori }}</span>
                  <p class="font-bold text-sm text-slate-900 mt-1">{{ item.judul }}</p>
                  <p class="text-[11px] text-slate-400">{{ item.nama_kk }} ({{ item.blok_rumah }}) • {{ item.tanggal }}</p>
                </div>
                <span :class="{
                        'bg-amber-100 text-amber-700': item.status === 'Baru',
                        'bg-blue-100 text-blue-700': item.status === 'Diproses',
                        'bg-emerald-100 text-emerald-700': item.status === 'Selesai',
                        'bg-rose-100 text-rose-700': item.status === 'Ditolak'
                      }"
                      class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0">
                  {{ item.status }}
                </span>
              </div>

              <p class="text-slate-600 whitespace-pre-line">{{ item.deskripsi }}</p>

              <a v-if="item.foto_url" :href="item.foto_url" target="_blank" class="block">
                <img :src="item.foto_url" class="w-full max-h-40 object-cover rounded-xl border" />
              </a>

              <div v-if="item.tanggapan" class="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                <p class="font-bold text-[11px]">Tanggapan Pengurus ({{ item.diupdate_oleh }}):</p>
                <p>{{ item.tanggapan }}</p>
              </div>

              <!-- Form Update Status (Khusus Pengurus) -->
              <template v-if="isPengurus">
                <div v-if="editId === item.id_laporan" class="pt-2 border-t border-slate-100 space-y-2">
                  <select v-model="editStatus" class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white">
                    <option value="Baru">Baru</option>
                    <option value="Diproses">Diproses</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Ditolak">Ditolak</option>
                  </select>
                  <input v-model="editTanggapan" type="text" placeholder="Tulis tanggapan / tindak lanjut..."
                         class="w-full px-3 py-2 rounded-lg border border-slate-300" />
                  <div class="grid grid-cols-2 gap-2">
                    <button @click="editId = ''" class="py-2 rounded-lg bg-slate-100 text-slate-600 font-semibold">Batal</button>
                    <button @click="submitUpdate(item)" :disabled="submitting" class="py-2 rounded-lg bg-emerald-600 text-white font-bold">Simpan</button>
                  </div>
                </div>
                <button v-else @click="openUpdate(item)"
                        class="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold">
                  Tanggapi / Ubah Status
                </button>
              </template>
            </div>
          </template>
        </div>
      </div>
    </div>
  `
};