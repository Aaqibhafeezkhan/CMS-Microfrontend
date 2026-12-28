<template>
  <div class="media-app">
    <header class="page-header"><div><p class="eyebrow">Digital asset management</p><h2>Media Library</h2><p class="subtitle">Upload, organize, preview and reuse assets across the CMS.</p></div><div class="header-actions"><button class="secondary" type="button" @click="toggleView">{{ viewMode === 'grid' ? '☷ List view' : '▦ Grid view' }}</button><button class="primary" type="button" :disabled="!canManageMedia" :title="canManageMedia ? '' : 'Only Editors and Administrators can upload media'" @click="openFilePicker">↑ Upload asset</button><input ref="fileInput" class="hidden-input" type="file" accept="image/*" multiple @change="handleUpload"></div></header>
    <div v-if="notice" class="notice success" role="status">{{ notice }}</div><div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <section class="stats"><div class="stat-card"><span>Total assets</span><strong>{{ assets.length }}</strong></div><div class="stat-card"><span>Images</span><strong>{{ imageCount }}</strong></div><div class="stat-card"><span>Tagged assets</span><strong>{{ taggedCount }}</strong></div><div class="stat-card"><span>Storage used</span><strong>{{ formatBytes(totalBytes) }}</strong></div></section>
    <section class="toolbar"><label class="search-field"><span class="sr-only">Search assets</span><input v-model.trim="search" type="search" placeholder="Search filename, alt text or tags"></label><label><span class="sr-only">Filter by type</span><select v-model="typeFilter"><option value="all">All types</option><option value="image">Images</option></select></label><label><span class="sr-only">Sort assets</span><select v-model="sortBy"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option><option value="size">Largest first</option></select></label><button v-if="hasFilters" class="text-button" type="button" @click="clearFilters">Clear filters</button></section>
    <div v-if="loading" class="state-card"><div class="spinner"></div><p>Loading media library…</p></div>
    <section v-else-if="filteredAssets.length" :class="['asset-container', viewMode]"><article v-for="asset in filteredAssets" :key="asset.id" class="asset-card"><button class="asset-preview" type="button" :aria-label="`Preview ${asset.name}`" @click="openDetails(asset)"><img :src="previewUrls[asset.id] || asset.url" :alt="asset.altText || asset.name" @error="markPreviewError(asset.id)"><span v-if="asset.previewError" class="preview-fallback">Preview unavailable</span></button><div class="asset-info"><button class="asset-name" type="button" @click="openDetails(asset)">{{ asset.name }}</button><p>{{ formatBytes(asset.bytes) }} · {{ asset.width && asset.height ? `${asset.width} × ${asset.height}` : 'Image' }}</p><div class="tags" v-if="asset.tags.length"><span v-for="tag in asset.tags.slice(0, 3)" :key="tag">#{{ tag }}</span><span v-if="asset.tags.length > 3">+{{ asset.tags.length - 3 }}</span></div><div class="card-actions"><button type="button" @click="openDetails(asset)">Details</button><button type="button" @click="selectAsset(asset)">Use asset</button></div></div></article></section>
    <section v-else class="empty-state"><div class="empty-icon">▧</div><h3>{{ assets.length ? 'No matching assets' : 'Your media library is empty' }}</h3><p>{{ assets.length ? 'Try a different search or filter.' : 'Upload an image to start building the library.' }}</p><button v-if="assets.length" class="secondary" type="button" @click="clearFilters">Clear filters</button><button v-else class="primary" type="button" :disabled="!canManageMedia" @click="openFilePicker">Upload your first asset</button></section>
    <div v-if="selectedAsset" class="modal-backdrop" role="presentation" @click.self="closeDetails"><aside class="details-panel" role="dialog" aria-modal="true" aria-labelledby="asset-details-title"><div class="panel-header"><div><p class="eyebrow">Asset details</p><h3 id="asset-details-title">{{ selectedAsset.name }}</h3></div><button class="icon-button" type="button" aria-label="Close details" @click="closeDetails">×</button></div><div class="large-preview"><img :src="previewUrls[selectedAsset.id] || selectedAsset.url" :alt="selectedAsset.altText || selectedAsset.name"></div><div class="metadata-grid"><div><span>Type</span><strong>{{ selectedAsset.type }}</strong></div><div><span>Size</span><strong>{{ formatBytes(selectedAsset.bytes) }}</strong></div><div><span>Dimensions</span><strong>{{ selectedAsset.width && selectedAsset.height ? `${selectedAsset.width} × ${selectedAsset.height}` : 'Unavailable' }}</strong></div><div><span>Uploaded</span><strong>{{ formatDate(selectedAsset.uploadedAt) }}</strong></div><div><span>Uploader</span><strong>{{ selectedAsset.uploader }}</strong></div></div><form class="metadata-form" @submit.prevent="saveMetadata"><label>Alt text<input v-model.trim="draftAltText" maxlength="180" placeholder="Describe the image"></label><label>Tags<input v-model="draftTags" maxlength="300" placeholder="e.g. product, homepage, team"></label><label>Reference<input :value="selectedAsset.url" readonly @focus="selectInput"></label><div class="panel-actions"><button v-if="canDownloadSelectedAsset" class="secondary" type="button" @click="downloadAsset">Download</button><button class="secondary" type="button" @click="copyReference">Copy reference</button><button class="secondary" type="button" @click="selectAsset(selectedAsset)">Use asset</button><button class="primary" type="submit" :disabled="!canManageMedia">Save metadata</button></div><button class="danger" type="button" :disabled="!canManageMedia" @click="requestDelete(selectedAsset)">Delete asset</button></form></aside></div>
    <div v-if="confirmDelete" class="modal-backdrop"><div class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title"><p class="eyebrow">Destructive action</p><h3 id="delete-title">Delete {{ confirmDelete.name }}?</h3><p>This removes the asset from this browser's media library. Articles using this cover reference will show a missing-cover fallback.</p><div v-if="deleteReferences.length" class="delete-references"><p><strong>This asset is used by these saved articles:</strong></p><ul><li v-for="article in deleteReferences" :key="article.id"><strong>{{ article.title }}</strong> <code>{{ article.id }}</code></li></ul><label class="delete-acknowledgement"><input v-model="confirmDeleteReferencesAcknowledged" type="checkbox"> I understand these articles will no longer have this cover image.</label></div><p v-else-if="deleteReferencesUnreadable" class="delete-warning" role="alert">Saved articles could not be checked for references to this asset. Deletion is disabled until the article collection can be read.</p><p v-else class="delete-no-references">No saved article references were found for this asset.</p><div class="panel-actions"><button class="secondary" type="button" @click="cancelDelete">Cancel</button><button class="danger solid" type="button" :disabled="!canConfirmDelete" @click="deleteAsset">{{ deleteReferences.length ? 'Delete anyway' : 'Delete asset' }}</button></div></div></div>
    <div v-if="altTextPrompt" class="modal-backdrop"><div class="confirm-dialog alt-text-dialog" role="dialog" aria-modal="true" aria-labelledby="alt-text-title" aria-describedby="alt-text-help"><p class="eyebrow">Accessibility check</p><h3 id="alt-text-title">Add alt text for {{ altTextPrompt.name }}</h3><p id="alt-text-help">This image has no alt text yet. Describe what it shows for people who cannot see it, or mark it as decorative if it adds no information.</p><form class="metadata-form" @submit.prevent="confirmAltTextSelection"><label>Alt text<input v-model.trim="altTextDraft" maxlength="180" placeholder="Describe the image" :disabled="altTextDecorative"></label><label class="checkbox-field"><input v-model="altTextDecorative" type="checkbox"> Mark as decorative (empty alt attribute)</label><p v-if="altTextError" class="field-error" role="alert">{{ altTextError }}</p><div class="panel-actions"><button class="secondary" type="button" @click="cancelAltTextPrompt">Cancel</button><button class="primary" type="submit">Use asset</button></div></form></div></div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
interface Asset { id: string; name: string; url: string; type: string; bytes: number; width: number | null; height: number | null; uploadedAt: string; uploader: string; altText: string; decorative?: boolean; tags: string[]; previewError?: boolean; }
const STORAGE_KEY = 'cms_assets'; const SESSION_KEY = 'cms_session'; const MAX_FILE_BYTES = 5 * 1024 * 1024; const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'];
const MEDIA_DB='cms-media-library'; const MEDIA_STORE='assets';
function openMediaDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(MEDIA_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(MEDIA_STORE)) {
        request.result.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error || new Error('Media storage could not be opened.'));
    request.onblocked = () => reject(new Error('Media storage is blocked by another open tab. Close other CMS tabs and retry.'));
  });
}
async function storeMediaBlob(id: string, blob: Blob): Promise<void> {
  const db = await openMediaDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      tx.objectStore(MEDIA_STORE).put({ id, blob });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Media could not be saved.'));
      tx.onabort = () => reject(tx.error || new Error('Media save was cancelled.'));
    });
  } finally {
    db.close();
  }
}
async function readMediaBlob(id: string): Promise<Blob | null> {
  const db = await openMediaDatabase();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readonly');
      const request = tx.objectStore(MEDIA_STORE).get(id);
      request.onsuccess = () => resolve(request.result?.blob || null);
      request.onerror = () => reject(request.error || new Error('Media could not be read.'));
      tx.onabort = () => reject(tx.error || new Error('Media read was cancelled.'));
    });
  } finally {
    db.close();
  }
}
async function removeMediaBlob(id: string): Promise<void> {
  const db = await openMediaDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      tx.objectStore(MEDIA_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Media could not be removed.'));
      tx.onabort = () => reject(tx.error || new Error('Media removal was cancelled.'));
    });
  } finally {
    db.close();
  }
}
function mediaAssetId(reference:string):string|null{return reference.startsWith('media://')?reference.slice(8):null;}
const ARTICLES_KEY = 'cms_articles';
function readStoredArticles(storage: any = localStorage): any {
  let raw: string | null;
  try { raw = storage.getItem(ARTICLES_KEY); } catch { return { articles: [], unreadable: true }; }
  if (raw === null) return { articles: [], unreadable: false };
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { articles: [], unreadable: true };
    const articles = parsed.map((item: any, index: number) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Stored article is invalid.');
      if (item.coverMediaReference != null && typeof item.coverMediaReference !== 'string') {
        throw new Error('Stored article media reference is invalid.');
      }
      if (item.id != null && typeof item.id !== 'string' && typeof item.id !== 'number') {
        throw new Error('Stored article ID is invalid.');
      }
      return {
        id: String(item.id || `article-migrated-${index}`),
        title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'Untitled article',
        coverMediaReference: typeof item.coverMediaReference === 'string' ? item.coverMediaReference.trim() : ''
      };
    });
    return { articles, unreadable: false };
  } catch { return { articles: [], unreadable: true }; }
}
function findArticleReferences(asset: Asset, storage: any = localStorage): any {
  const references = new Set<string>();
  if (asset.url && asset.url.trim()) references.add(asset.url.trim());
  if (asset.id) references.add(`media://${asset.id}`);
  const stored = readStoredArticles(storage);
  return {
    articles: stored.articles
      .filter((article: any) => article.coverMediaReference && references.has(article.coverMediaReference))
      .map((article: any) => ({ id: article.id, title: article.title })),
    unreadable: stored.unreadable
  };
}

function createId(): string { return `media-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; }
function getUploader(): string { try { const session = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}'); return session.user?.name || session.user?.email || session.name || 'Current User'; } catch { return 'Current User'; } }
function seedAssets(): Asset[] { return [
  { id: 'media-seed-1', name: 'modern_workspace.jpg', url: 'https://images.unsplash.com/photo-1497215728101-856f4ea42174?auto=format&fit=crop&q=80&w=1200', type: 'image/jpeg', bytes: 1400000, width: 1200, height: 800, uploadedAt: '2026-04-10T09:00:00.000Z', uploader: 'Admin', altText: 'Modern workspace', tags: ['workspace', 'office'] },
  { id: 'media-seed-2', name: 'abstract_design_system.jpg', url: 'https://images.unsplash.com/photo-1558655146-d09347e92766?auto=format&fit=crop&q=80&w=1200', type: 'image/jpeg', bytes: 2100000, width: 1200, height: 800, uploadedAt: '2026-04-12T09:00:00.000Z', uploader: 'Admin', altText: 'Abstract design system', tags: ['design', 'branding'] },
  { id: 'media-seed-3', name: 'server_infrastructure.jpg', url: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc51?auto=format&fit=crop&q=80&w=1200', type: 'image/jpeg', bytes: 3200000, width: 1200, height: 800, uploadedAt: '2026-04-15T09:00:00.000Z', uploader: 'Admin', altText: 'Server infrastructure', tags: ['infrastructure', 'technology'] },
  { id: 'media-seed-4', name: 'team_collaboration.jpg', url: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&q=80&w=1200', type: 'image/jpeg', bytes: 1800000, width: 1200, height: 800, uploadedAt: '2026-04-18T09:00:00.000Z', uploader: 'Admin', altText: 'Team collaborating', tags: ['team', 'collaboration'] }
]; }
function normalizeAsset(raw: Partial<Asset>, index: number): Asset { return { id: String(raw.id || `media-migrated-${Date.now()}-${index}`), name: raw.name || 'Untitled asset', url: raw.url || '', type: raw.type || 'image/jpeg', bytes: Number(raw.bytes || 0), width: raw.width ?? null, height: raw.height ?? null, uploadedAt: raw.uploadedAt || new Date().toISOString(), uploader: raw.uploader || 'Current User', altText: raw.altText || '', decorative: raw.decorative === true, tags: Array.isArray(raw.tags) ? raw.tags.map(String).filter(Boolean) : [] }; }
function readAssets(): Asset[] {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    const seeded = seedAssets();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }
  const parsed = JSON.parse(saved);
  if (!Array.isArray(parsed)) throw new Error('Stored media data is invalid.');
  return parsed.map(normalizeAsset);
}
function emitMediaEvent(name: string, asset: Asset): void { window.dispatchEvent(new CustomEvent(name, { detail: { assetId: asset.id, name: asset.name, actor: getUploader(), url: asset.url, reference: asset.url, type: asset.type, size: asset.bytes, width: asset.width, height: asset.height, uploader: asset.uploader, uploadedAt: asset.uploadedAt, tags: asset.tags, altText: asset.altText, decorative: asset.decorative === true, source: 'cms-vue-media' } })); }
export default Vue.extend({
  name: 'MediaApp',
  data() { return { assets: [] as Asset[], previewUrls: {} as Record<string, string>, assetSyncVersion: 0, loading: true, error: '', notice: '', search: '', typeFilter: 'all', sortBy: 'newest', viewMode: 'grid', selectedAsset: null as Asset | null, confirmDelete: null as Asset | null, deleteReferences: [] as Array<{ id: string; title: string }>, deleteReferencesUnreadable: false, confirmDeleteReferencesAcknowledged: false, altTextPrompt: null as Asset | null, altTextDraft: '', altTextDecorative: false, altTextError: '', draftAltText: '', draftTags: '', sessionRole: 'Guest' }; },
  computed: {
    filteredAssets(): Asset[] { const query = this.search.toLowerCase(); return this.assets.filter((asset: Asset) => { const haystack = [asset.name, asset.altText, asset.uploader, ...asset.tags].join(' ').toLowerCase(); return (!query || haystack.includes(query)) && (this.typeFilter === 'all' || asset.type.startsWith(`${this.typeFilter}/`)); }).sort((a: Asset, b: Asset) => { if (this.sortBy === 'name') return a.name.localeCompare(b.name); if (this.sortBy === 'size') return b.bytes - a.bytes; const comparison = new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime(); return this.sortBy === 'oldest' ? -comparison : comparison; }); },
    imageCount(): number { return this.assets.filter((asset: Asset) => asset.type.startsWith('image/')).length; },
    taggedCount(): number { return this.assets.filter((asset: Asset) => asset.tags.length > 0).length; },
    totalBytes(): number { return this.assets.reduce((total: number, asset: Asset) => total + asset.bytes, 0); },
    hasFilters(): boolean { return Boolean(this.search || this.typeFilter !== 'all' || this.sortBy !== 'newest'); },
    canManageMedia(): boolean { return this.sessionRole === 'Administrator' || this.sessionRole === 'Editor'; },
    canDownloadSelectedAsset(): boolean { return Boolean(this.selectedAsset && mediaAssetId(this.selectedAsset.url)); },
    canConfirmDelete(): boolean { return Boolean(this.confirmDelete) && !this.deleteReferencesUnreadable && (this.deleteReferences.length === 0 || this.confirmDeleteReferencesAcknowledged); }
  },
  mounted() {
    const vm = this as any;
    vm.syncSessionRole();
    window.addEventListener('storage', vm.handleSessionStorage);
    window.addEventListener('auth:login', vm.syncSessionRole);
    window.addEventListener('auth:logout', vm.syncSessionRole);
    void vm.refreshAssetsFromStorage(true).finally(() => { vm.loading = false; });
  },
  beforeDestroy() {
    this.assetSyncVersion += 1;
    window.removeEventListener('storage', (this as any).handleSessionStorage);
    window.removeEventListener('auth:login', (this as any).syncSessionRole);
    window.removeEventListener('auth:logout', (this as any).syncSessionRole);
    Object.values(this.previewUrls).forEach(url => URL.revokeObjectURL(url));
  },
  methods: {
    syncSessionRole(): void {
      try {
        const session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
        const user = session && session.user;
        const expiresAt = Number(session && session.expiresAt);
        const allowedRoles = ['Administrator', 'Editor', 'Contributor'];
        this.sessionRole = user && typeof user.id === 'string' && user.id.trim() &&
          allowedRoles.indexOf(user.role) >= 0 && Number.isFinite(expiresAt) && expiresAt > Date.now()
          ? user.role
          : 'Guest';
      } catch {
        this.sessionRole = 'Guest';
      }
    },
    async refreshAssetsFromStorage(seedMissing = false): Promise<void> {
      const syncVersion = ++this.assetSyncVersion;
      let nextAssets: Asset[];
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === null && seedMissing) nextAssets = readAssets();
        else if (saved === null) nextAssets = [];
        else {
          const parsed = JSON.parse(saved);
          if (!Array.isArray(parsed)) throw new Error('Stored media data is invalid.');
          nextAssets = parsed.map(normalizeAsset);
        }
      } catch {
        this.error = 'The stored media library could not be read. Existing browser data was not overwritten.';
        return;
      }

      const currentAssets = new Map(this.assets.map(asset => [asset.id, asset]));
      const nextPreviewUrls: Record<string, string> = {};
      const createdUrls: string[] = [];
      let missingAssetName = '';

      for (const asset of nextAssets) {
        const id = mediaAssetId(asset.url);
        if (!id) continue;
        const previousAsset = currentAssets.get(asset.id);
        const existingUrl = this.previewUrls[asset.id];
        if (previousAsset && mediaAssetId(previousAsset.url) === id && existingUrl) {
          nextPreviewUrls[asset.id] = existingUrl;
          continue;
        }
        try {
          const blob = await readMediaBlob(id);
          if (syncVersion !== this.assetSyncVersion) {
            createdUrls.forEach(url => URL.revokeObjectURL(url));
            return;
          }
          if (blob) {
            const objectUrl = URL.createObjectURL(blob);
            createdUrls.push(objectUrl);
            nextPreviewUrls[asset.id] = objectUrl;
          } else if (!missingAssetName) {
            missingAssetName = asset.name;
          }
        } catch {
          if (!missingAssetName) missingAssetName = asset.name;
        }
      }

      if (syncVersion !== this.assetSyncVersion) {
        createdUrls.forEach(url => URL.revokeObjectURL(url));
        return;
      }

      Object.entries(this.previewUrls).forEach(([id, url]) => {
        if (nextPreviewUrls[id] !== url) URL.revokeObjectURL(url);
      });
      this.previewUrls = nextPreviewUrls;
      this.assets = nextAssets;

      if (this.selectedAsset) {
        const previousSelected = this.selectedAsset;
        const updatedSelected = nextAssets.find(asset => asset.id === previousSelected.id);
        if (!updatedSelected) this.selectedAsset = null;
        else {
          if (this.draftAltText === previousSelected.altText) this.draftAltText = updatedSelected.altText;
          if (this.draftTags === previousSelected.tags.join(', ')) this.draftTags = updatedSelected.tags.join(', ');
          this.selectedAsset = updatedSelected;
        }
      }

      if (missingAssetName) this.error = 'The original file for ' + missingAssetName + ' is missing from browser media storage.';
      else if (this.error.startsWith('The original file for ')) this.error = '';
    },
    handleSessionStorage(event: StorageEvent): void {
      if (event.key === SESSION_KEY || event.key === null) this.syncSessionRole();
      if (event.key === STORAGE_KEY || event.key === null) void this.refreshAssetsFromStorage();
    },
    saveAssets(): boolean { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.assets)); this.error = ''; return true; } catch { this.error = 'The media library could not be saved. Browser storage may be unavailable or full.'; return false; } },
    openFilePicker(): void { (this.$refs.fileInput as HTMLInputElement).click(); }, toggleView(): void { this.viewMode = this.viewMode === 'grid' ? 'list' : 'grid'; }, clearFilters(): void { this.search = ''; this.typeFilter = 'all'; this.sortBy = 'newest'; },
    formatBytes(bytes: number): string { if (!bytes) return '0 B'; const units = ['B', 'KB', 'MB', 'GB']; const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1); return `${(bytes / Math.pow(1024, index)).toFixed(index ? 1 : 0)} ${units[index]}`; },
    formatDate(value: string): string { return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(value)); }, notify(message: string): void { this.notice = message; window.setTimeout(() => { this.notice = ''; }, 3000); },
    async handleUpload(event: Event): Promise<void> {
      const input = event.target as HTMLInputElement;
      if (!this.canManageMedia) { this.error = 'Only Editors and Administrators can upload media.'; input.value = ''; return; }
      const files = Array.from(input.files || []); if (!files.length) return; let uploaded = 0;
      for (const file of files) {
        if (!ALLOWED_TYPES.includes(file.type)) { this.error = file.name + ' is not a supported image type.'; continue; }
        if (file.size > MAX_FILE_BYTES) { this.error = file.name + ' exceeds the 5 MB upload limit.'; continue; }
        const imageUrl = URL.createObjectURL(file);
        try {
          const dimensions = await new Promise<{width:number;height:number}>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});image.onerror=()=>reject(new Error('The selected file is not a readable image.'));image.src=imageUrl;});
          const id=createId(); const asset:Asset={id,name:file.name,url:'media://'+id,type:file.type,bytes:file.size,width:dimensions.width||null,height:dimensions.height||null,uploadedAt:new Date().toISOString(),uploader:getUploader(),altText:'',tags:[]};
          await storeMediaBlob(id,file); const previous=this.assets.slice(); this.assets.unshift(asset);
          if(!this.saveAssets()){this.assets=previous;await removeMediaBlob(id);URL.revokeObjectURL(imageUrl);continue;}
          this.$set(this.previewUrls,id,imageUrl);emitMediaEvent('media:uploaded',asset);uploaded+=1;
        } catch(failure){URL.revokeObjectURL(imageUrl);this.error=failure instanceof Error?failure.message:'Could not store '+file.name+'.';}
      }
      if(uploaded)this.notify(uploaded+(uploaded===1?' asset uploaded.':' assets uploaded.'));input.value='';
    },
    openDetails(asset: Asset): void { this.selectedAsset = asset; this.draftAltText = asset.altText; this.draftTags = asset.tags.join(', '); this.error = ''; }, closeDetails(): void { this.selectedAsset = null; },
    saveMetadata(): void { if (!this.selectedAsset) return; if (!this.canManageMedia) { this.error = 'Only Editors and Administrators can edit media metadata.'; return; } const tags=Array.from(new Set(this.draftTags.split(',').map((tag:string)=>tag.trim().toLowerCase()).filter(Boolean)));const updated={...this.selectedAsset,altText:this.draftAltText,tags};const previous=this.assets;this.assets=this.assets.map((asset:Asset)=>asset.id===updated.id?updated:asset);if(!this.saveAssets()){this.assets=previous;return;}this.selectedAsset=updated;emitMediaEvent('media:updated',updated);this.notify('Asset metadata saved.');},
    copyReference(): void { if (!this.selectedAsset) return; navigator.clipboard?.writeText(this.selectedAsset.url).then(() => this.notify('Asset reference copied.')).catch(() => { this.error = 'The asset reference could not be copied.'; }); }, selectInput(event: Event): void { (event.target as HTMLInputElement).select(); },
    async downloadAsset(): Promise<void> {
      if (!this.selectedAsset) return;
      const id = mediaAssetId(this.selectedAsset.url);
      if (!id) { this.error = 'Only locally uploaded assets can be downloaded.'; return; }
      try {
        const blob = await readMediaBlob(id);
        if (!blob) { this.error = 'The original file for ' + this.selectedAsset.name + ' is missing from browser media storage.'; return; }
        const downloadBlob = blob.type ? blob : new Blob([blob], { type: this.selectedAsset.type || 'application/octet-stream' });
        const objectUrl = URL.createObjectURL(downloadBlob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = this.selectedAsset.name || 'download';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        this.notify('Download started for ' + this.selectedAsset.name + '.');
      } catch (failure) {
        this.error = failure instanceof Error ? failure.message : 'The asset could not be downloaded.';
      }
    },
    selectAsset(asset: Asset): void {
      if (asset.decorative === true) { this.emitSelection(asset, '', true); return; }
      const altText = String(asset.altText || '').trim();
      if (!altText) {
        this.altTextPrompt = asset;
        this.altTextDraft = '';
        this.altTextDecorative = false;
        this.altTextError = '';
        return;
      }
      this.emitSelection(asset, altText, false);
    },
    emitSelection(asset: Asset, altText: string, decorative: boolean): boolean {
      const detail={assetId:asset.id,name:asset.name,reference:asset.url,type:asset.type,size:asset.bytes,width:asset.width,height:asset.height,altText,decorative,source:'cms-vue-media'};
      try {
        localStorage.setItem('cms_media_selection',JSON.stringify(detail));
      } catch {
        this.error = 'The media selection could not be shared with Editorial because browser storage is unavailable or full.';
        return false;
      }
      window.dispatchEvent(new CustomEvent('media:selected',{detail}));
      this.notify(asset.name+' selected. Return to the editorial editor to apply it.');
      return true;
    },
    confirmAltTextSelection(): void {
      if (!this.altTextPrompt) return;
      const asset = this.altTextPrompt;
      const decorative = this.altTextDecorative === true;
      const altText = decorative ? '' : String(this.altTextDraft || '').trim();
      if (!decorative && !altText) {
        this.altTextError = 'Enter alt text or mark the image as decorative.';
        return;
      }
      let selectedAsset = asset;
      if (this.canManageMedia) {
        const updated = { ...asset, altText, decorative };
        const previous = this.assets;
        this.assets = this.assets.map((item: Asset) => item.id === updated.id ? updated : item);
        if (!this.saveAssets()) {
          this.assets = previous;
          this.altTextError = 'The alt text could not be saved. Browser storage may be unavailable or full.';
          return;
        }
        if (this.selectedAsset && this.selectedAsset.id === updated.id) {
          this.selectedAsset = updated;
          this.draftAltText = updated.altText;
        }
        emitMediaEvent('media:updated', updated);
        selectedAsset = updated;
      }
      this.altTextPrompt = null;
      this.altTextDraft = '';
      this.altTextDecorative = false;
      this.altTextError = '';
      this.emitSelection(selectedAsset, altText, decorative);
    },
    cancelAltTextPrompt(): void {
      this.altTextPrompt = null;
      this.altTextDraft = '';
      this.altTextDecorative = false;
      this.altTextError = '';
    },
    requestDelete(asset: Asset): void {
      if (!this.canManageMedia) { this.error = 'Only Editors and Administrators can delete media.'; return; }
      this.error = '';
      const references = findArticleReferences(asset);
      this.deleteReferences = references.articles;
      this.deleteReferencesUnreadable = references.unreadable;
      this.confirmDeleteReferencesAcknowledged = false;
      this.confirmDelete = asset;
    },
    cancelDelete(): void {
      this.confirmDelete = null;
      this.deleteReferences = [];
      this.deleteReferencesUnreadable = false;
      this.confirmDeleteReferencesAcknowledged = false;
    },
    async deleteAsset(): Promise<void> {
      if (!this.confirmDelete) return;
      if (!this.canManageMedia) { this.error = 'Only Editors and Administrators can delete media.'; this.cancelDelete(); return; }

      const asset = this.confirmDelete;
      const latestReferences = findArticleReferences(asset);
      if (latestReferences.unreadable) {
        this.deleteReferences = [];
        this.deleteReferencesUnreadable = true;
        this.confirmDeleteReferencesAcknowledged = false;
        this.error = 'Saved articles could not be checked for references to this asset. Deletion was not performed.';
        return;
      }

      const referencesChanged = this.deleteReferencesUnreadable ||
        JSON.stringify(latestReferences.articles) !== JSON.stringify(this.deleteReferences);
      if (referencesChanged) {
        this.deleteReferences = latestReferences.articles;
        this.deleteReferencesUnreadable = false;
        this.confirmDeleteReferencesAcknowledged = false;
        this.error = 'Saved article references changed. Review the updated list and confirm again before deleting.';
        return;
      }

      if (this.deleteReferences.length > 0 && !this.confirmDeleteReferencesAcknowledged) {
        this.error = 'Confirm that the articles referencing this asset will show a missing cover before deleting it.';
        return;
      }

      const previous = this.assets;
      this.assets = this.assets.filter((item: Asset) => item.id !== asset.id);
      if (!this.saveAssets()) { this.assets = previous; return; }
      const id = mediaAssetId(asset.url);
      try { if (id) await removeMediaBlob(id); }
      catch {
        this.assets = previous; this.saveAssets();
        this.error = 'The asset could not be removed from media storage.';
        return;
      }
      if (this.previewUrls[asset.id]) { URL.revokeObjectURL(this.previewUrls[asset.id]); this.$delete(this.previewUrls, asset.id); }
      emitMediaEvent('media:deleted', asset);
      if (this.selectedAsset?.id === asset.id) this.selectedAsset = null;
      this.cancelDelete();
      this.error = '';
      this.notify('Asset deleted.');
    },
    markPreviewError(id: string): void { this.assets = this.assets.map((asset: Asset) => asset.id === id ? { ...asset, previewError: true } : asset); }
  }
});
</script>
<style scoped>
.media-app{color:var(--primary)}.page-header{display:flex;justify-content:space-between;align-items:flex-end;gap:2rem;margin-bottom:2rem;border-bottom:1px solid var(--border);padding-bottom:2rem}.eyebrow{margin:0 0 .35rem;color:var(--text-muted);font-size:.72rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase}h2{margin:0;font-size:2.35rem;line-height:1.05;font-weight:900;letter-spacing:-.04em}.subtitle{margin:.65rem 0 0;color:var(--text-muted);font-weight:500}.header-actions,.panel-actions,.card-actions{display:flex;gap:.65rem;align-items:center;flex-wrap:wrap}button,input,select{font:inherit}button{cursor:pointer}.primary,.secondary,.danger,.text-button{border-radius:10px;padding:.72rem 1rem;font-weight:800;transition:.2s ease}.primary{border:0;color:white;background:var(--primary-gradient);box-shadow:var(--shadow-sm)}.secondary{border:1px solid var(--border);background:white;color:var(--primary)}.danger{border:1px solid #fecdd3;background:#fff1f2;color:#be123c}.danger.solid{background:#be123c;border-color:#be123c;color:white}.text-button{border:0;background:transparent;color:var(--primary)}.primary:hover,.secondary:hover,.danger:hover{transform:translateY(-1px)}.hidden-input{display:none}.notice{margin-bottom:1rem;border-radius:10px;padding:.8rem 1rem;font-weight:700}.notice.success{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0}.notice.error{background:#fff1f2;color:#be123c;border:1px solid #fecdd3}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:1rem;margin-bottom:1.5rem}.stat-card{padding:1.1rem 1.25rem;border:1px solid var(--border);border-radius:14px;background:white;box-shadow:var(--shadow-sm)}.stat-card span{display:block;color:var(--text-muted);font-size:.78rem;font-weight:700}.stat-card strong{display:block;margin-top:.3rem;font-size:1.55rem}.toolbar{display:grid;grid-template-columns:1fr 180px 180px auto;gap:.75rem;margin-bottom:1.5rem}.toolbar input,.toolbar select,.metadata-form input{width:100%;box-sizing:border-box;border:1px solid var(--border);border-radius:10px;background:white;padding:.72rem .85rem;color:var(--primary);outline:none}.toolbar input:focus,.toolbar select:focus,.metadata-form input:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(79,70,229,.1)}.asset-container.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:1rem}.asset-container.list{display:grid;gap:.75rem}.asset-card{overflow:hidden;border:1px solid var(--border);border-radius:14px;background:white;box-shadow:var(--shadow-sm)}.asset-container.list .asset-card{display:grid;grid-template-columns:140px 1fr}.asset-preview{position:relative;display:block;width:100%;aspect-ratio:4/3;padding:0;border:0;background:#f8fafc;overflow:hidden}.asset-container.list .asset-preview{aspect-ratio:1}.asset-preview img{width:100%;height:100%;object-fit:cover;display:block}.preview-fallback{position:absolute;inset:0;display:grid;place-items:center;color:var(--text-muted);font-size:.8rem}.asset-info{padding:1rem}.asset-name{display:block;max-width:100%;overflow:hidden;border:0;padding:0;background:transparent;color:var(--primary);text-align:left;text-overflow:ellipsis;white-space:nowrap;font-weight:850}.asset-info p{margin:.4rem 0;color:var(--text-muted);font-size:.78rem}.tags{display:flex;gap:.3rem;flex-wrap:wrap;min-height:1.35rem}.tags span{border-radius:999px;background:#eef2ff;color:#4338ca;padding:.18rem .45rem;font-size:.68rem;font-weight:700}.card-actions{margin-top:.8rem}.card-actions button{border:0;background:transparent;color:var(--primary);padding:0;font-size:.75rem;font-weight:800}.card-actions button+button{margin-left:auto}.empty-state,.state-card{display:grid;place-items:center;gap:.7rem;min-height:320px;padding:2rem;border:2px dashed var(--border);border-radius:14px;background:#fafafa;text-align:center}.empty-state h3,.state-card p{margin:0}.empty-state p{margin:0 0 .4rem;color:var(--text-muted)}.empty-icon{font-size:2.5rem}.spinner{width:28px;height:28px;border:3px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:spin .8s linear infinite}.modal-backdrop{position:fixed;z-index:100;inset:0;display:flex;justify-content:flex-end;background:rgba(15,23,42,.45)}.details-panel{width:min(520px,100%);height:100%;overflow-y:auto;box-sizing:border-box;padding:1.5rem;background:white;box-shadow:-12px 0 30px rgba(15,23,42,.15)}.panel-header{display:flex;justify-content:space-between;gap:1rem;margin-bottom:1rem}.panel-header h3,.confirm-dialog h3{margin:0;font-size:1.25rem;overflow-wrap:anywhere}.icon-button{width:36px;height:36px;border:1px solid var(--border);border-radius:9px;background:white;font-size:1.4rem}.large-preview{overflow:hidden;margin-bottom:1rem;border-radius:12px;background:#f8fafc}.large-preview img{display:block;width:100%;max-height:330px;object-fit:contain}.metadata-grid{display:grid;grid-template-columns:1fr 1fr;gap:.75rem;margin-bottom:1.25rem}.metadata-grid div{border:1px solid var(--border);border-radius:10px;padding:.75rem}.metadata-grid span{display:block;color:var(--text-muted);font-size:.68rem;font-weight:700}.metadata-grid strong{display:block;margin-top:.2rem;overflow-wrap:anywhere;font-size:.78rem}.metadata-form{display:grid;gap:1rem}.metadata-form label{display:grid;gap:.4rem;color:var(--primary);font-size:.78rem;font-weight:800}.metadata-form .panel-actions{justify-content:flex-end}.confirm-dialog{align-self:center;width:min(440px,calc(100% - 2rem));box-sizing:border-box;padding:1.5rem;border-radius:14px;background:white;box-shadow:var(--shadow-lg)}.confirm-dialog p:not(.eyebrow){color:var(--text-muted);line-height:1.55}.delete-references{margin:1rem 0;padding:.85rem 1rem;border:1px solid var(--border);border-radius:10px;background:#f8fafc}.delete-references p{margin:.1rem 0 .6rem}.delete-references ul{display:grid;gap:.55rem;margin:0;padding-left:1.25rem}.delete-references li{line-height:1.45;overflow-wrap:anywhere}.delete-references code{font-size:.78rem}.delete-acknowledgement{display:flex;align-items:flex-start;gap:.55rem;margin-top:.85rem;color:var(--primary);font-size:.82rem;font-weight:700;line-height:1.4}.delete-acknowledgement input{width:auto;margin-top:.15rem}.delete-warning{padding:.75rem;border:1px solid #fda4af;border-radius:8px;background:#fff1f2;color:#9f1239!important;font-weight:700}.delete-no-references{font-size:.9rem}.metadata-form .checkbox-field{display:flex;align-items:center;gap:.5rem}.metadata-form .checkbox-field input{width:auto}.field-error{margin:0;color:#be123c;font-size:.78rem;font-weight:700}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}@keyframes spin{to{transform:rotate(360deg)}}
@media(max-width:900px){.stats{grid-template-columns:repeat(2,1fr)}.toolbar{grid-template-columns:1fr 1fr}.search-field{grid-column:1/-1}}@media(max-width:650px){.page-header{align-items:flex-start;flex-direction:column}h2{font-size:1.8rem}.header-actions{width:100%}.header-actions button{flex:1}.toolbar{grid-template-columns:1fr}.search-field{grid-column:auto}.asset-container.list .asset-card{grid-template-columns:100px 1fr}.metadata-grid{grid-template-columns:1fr}}
</style>
