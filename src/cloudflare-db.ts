// ============================================================================
// Cloudflare D1 Backend Bridge (Replaces Firebase & Local Browser Storage)
// سامانه ثبت فعالیت‌ها - نسخه 3.3.0
// ============================================================================

export interface CloudPermissions {
  orgManage: boolean;
  adminManage: boolean;
  backup: boolean;
  personnelManage: boolean;
  assetRebuildable: boolean;
}

export interface CloudAdminRecord {
  username: string;
  fullName: string;
  password?: string;
  supervision: string;
  unit: string;
  isSuperAdmin: boolean;
  permissions: CloudPermissions;
}

export interface OrgUnit {
  name: string;
  supervision: string;
  warehouseAssetId?: string;
}

export interface OrgStructureData {
  version: string;
  supervisions: string[];
  units: OrgUnit[];
}

export interface AssetItem {
  id: string;
  asset: string;
  assetShort?: string;
  rebuildable: string;
  description: string;
  supervision: string;
  unit: string;
  createdAt?: string;
  importedFromExcel?: boolean;
}

export interface PersonnelOverrideDoc {
  code: string;
  action: 'upsert' | 'delete';
  name: string;
  nationalId?: string;
  mobile?: string;
  management?: string;
  supervision?: string;
  serviceUnit?: string;
  jobTitle?: string;
}

const ORG_STRUCTURE_VERSION = 'v3_telecom_tech_workshops';
const ADMIN_TOKEN_KEY = 'cf_admin_token';
const OPERATOR_PROFILE_KEY = 'automation_operator_profile';
const BOOTSTRAP_CACHE_KEY = 'cf_offline_bootstrap_cache_v1';

interface OfflineBootstrapCache {
  orgStructure?: OrgStructureData;
  assets?: AssetItem[];
  personnelOverrides?: PersonnelOverrideDoc[];
  savedAt?: string;
}

function readOfflineBootstrapCache(): OfflineBootstrapCache {
  try {
    const raw = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as OfflineBootstrapCache;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOfflineBootstrapCache(data: OfflineBootstrapCache): void {
  try {
    localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify({
      ...data,
      savedAt: new Date().toISOString(),
    }));
  } catch {
    // ignore quota errors
  }
}

function readInitialOperatorProfile(): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(OPERATOR_PROFILE_KEY) || sessionStorage.getItem(OPERATOR_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && (parsed.personnelId || parsed.name)) {
      try {
        localStorage.setItem(OPERATOR_PROFILE_KEY, JSON.stringify(parsed));
      } catch {
        // ignore
      }
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

const DEFAULT_SUPERVISIONS: string[] = [
  'سرپرستی مخابرات',
  'سرپرستی خدمات فنی',
  'سرپرستی اتوماسیون کارگاه ها',
];

const DEFAULT_UNITS: OrgUnit[] = [
  { name: 'واحد اعلام حریق', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-FIRE-01' },
  { name: 'واحد صوتی و تصویری', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-AV-01' },
  { name: 'واحد شبکه مخابرات', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-NET-01' },
  { name: 'واحد اسکادا', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-SCADA-01' },
  { name: 'واحد تعمیرگاه مخابرات', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-TELREP-01' },
  { name: 'واحد مراکز تلفن', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-TEL-01' },
  { name: 'واحد توزین', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-SCALE-01' },
  { name: 'واحد کارگاه مکانیک', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-MECH-01' },
  { name: 'واحد ابزار دقیق', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-INST-01' },
  { name: 'واحد ازمایشگاه الکترونیک و کامپیوتر', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-LAB-01' },
  { name: 'اتوماسیون نورد', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-ROLL-01' },
  { name: 'اتوماسیون کک سازی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-COKE-01' },
  { name: 'اتوماسیون فولادسازی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-STEEL-01' },
  { name: 'اتوماسیون آگلومراسیون', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-AGGLO-01' },
  { name: 'اتوماسیون نیروگاهها', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-POWER-01' },
  { name: 'اتوماسیون انرژی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-ENRG-01' },
  { name: 'اتوماسیون آبرسانی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-WATER-01' },
];

const initialBootCache = readOfflineBootstrapCache();

const cloudCache = {
  ready: false,
  d1Connected: false,
  d1ErrorCode: '' as string,
  d1Error: '' as string,
  adminSignedIn: false,
  adminProfile: null as CloudAdminRecord | null,
  graphs: [] as Array<Record<string, unknown>>,
  admins: [] as CloudAdminRecord[],
  orgStructure: (initialBootCache.orgStructure && Array.isArray(initialBootCache.orgStructure.supervisions)
    ? initialBootCache.orgStructure
    : {
        version: ORG_STRUCTURE_VERSION,
        supervisions: [...DEFAULT_SUPERVISIONS],
        units: [...DEFAULT_UNITS],
      }) as OrgStructureData,
  assets: (Array.isArray(initialBootCache.assets) ? initialBootCache.assets : []) as AssetItem[],
  personnelOverrides: (Array.isArray(initialBootCache.personnelOverrides)
    ? initialBootCache.personnelOverrides
    : []) as PersonnelOverrideDoc[],
  operatorProfile: readInitialOperatorProfile(),
};

function notifyUI(reason: string) {
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.onCloudStateSync === 'function') {
    try {
      (w.onCloudStateSync as (r: string) => void)(reason);
    } catch (e) {
      console.warn('onCloudStateSync note:', e);
    }
  }
  window.dispatchEvent(new CustomEvent('cloudDataUpdated', { detail: { reason } }));
}

function getToken(): string {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setToken(token: string) {
  try {
    if (token) sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    else sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function apiFetch<T = Record<string, unknown>>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers,
      cache: 'no-store',
    });
  } catch (networkErr) {
    const err = new Error((networkErr as Error)?.message || 'عدم دسترسی به شبکه');
    (err as unknown as { code?: string; isNetworkError?: boolean }).code = 'NETWORK_ERROR';
    (err as unknown as { isNetworkError?: boolean }).isNetworkError = true;
    throw err;
  }

  const ctype = res.headers.get('content-type') || '';
  if (!ctype.includes('application/json')) {
    const err = new Error('سرویس API کلادفلر در این محیط فعال نیست');
    (err as unknown as { code?: string }).code = 'WORKER_INACTIVE';
    throw err;
  }

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || data.ok === false) {
    const err = new Error(String(data.error || `HTTP ${res.status}`));
    (err as unknown as { code?: string; status?: number }).code = String(data.code || '');
    (err as unknown as { status?: number }).status = res.status;
    throw err;
  }

  return data as T;
}

export async function refreshBootstrap(): Promise<boolean> {
  try {
    await apiFetch('/api/health');
    cloudCache.d1Connected = true;
    cloudCache.d1ErrorCode = '';
    cloudCache.d1Error = '';

    const boot = await apiFetch<{
      orgStructure?: OrgStructureData;
      assets?: AssetItem[];
      personnelOverrides?: PersonnelOverrideDoc[];
    }>('/api/bootstrap');

    if (boot.orgStructure) {
      cloudCache.orgStructure = {
        version: boot.orgStructure.version || ORG_STRUCTURE_VERSION,
        supervisions: Array.isArray(boot.orgStructure.supervisions)
          ? boot.orgStructure.supervisions
          : [...DEFAULT_SUPERVISIONS],
        units: Array.isArray(boot.orgStructure.units)
          ? boot.orgStructure.units
              .map((u) => ({
                name: String(u?.name || '').trim(),
                supervision: String(u?.supervision || '').trim(),
                warehouseAssetId: String(u?.warehouseAssetId || '').trim(),
              }))
              .filter((u) => u.name.length > 0)
          : [...DEFAULT_UNITS],
      };
      notifyUI('orgStructure');
    }

    if (Array.isArray(boot.assets)) {
      cloudCache.assets = boot.assets;
      notifyUI('assets');
    }

    if (Array.isArray(boot.personnelOverrides)) {
      cloudCache.personnelOverrides = boot.personnelOverrides;
      notifyUI('personnelOverrides');
    }

    writeOfflineBootstrapCache({
      orgStructure: cloudCache.orgStructure,
      assets: cloudCache.assets,
      personnelOverrides: cloudCache.personnelOverrides,
    });

    cloudCache.ready = true;
    notifyUI('status');
    return true;
  } catch (err) {
    const e = err as Error & { code?: string };
    cloudCache.ready = true;
    cloudCache.d1Connected = false;
    cloudCache.d1ErrorCode = e.code || 'CONNECTION_ERROR';
    cloudCache.d1Error = e.message || 'خطا در اتصال به پایگاه داده کلادفلر';
    if (cloudCache.assets.length > 0) notifyUI('assets');
    if (cloudCache.personnelOverrides.length > 0) notifyUI('personnelOverrides');
    notifyUI('status');
    return false;
  }
}

async function restoreAdminSession() {
  const token = getToken();
  if (!token) return;
  try {
    const res = await apiFetch<{ admin: CloudAdminRecord }>('/api/auth/me');
    if (res.admin) {
      cloudCache.adminSignedIn = true;
      cloudCache.adminProfile = res.admin;
      notifyUI('adminSignedIn');
    }
  } catch {
    setToken('');
    cloudCache.adminSignedIn = false;
    cloudCache.adminProfile = null;
  }
}

export async function adminLogin(username: string, password: string): Promise<CloudAdminRecord> {
  const res = await apiFetch<{ token: string; admin: CloudAdminRecord }>('/api/auth/admin-login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setToken(res.token);
  cloudCache.adminSignedIn = true;
  cloudCache.adminProfile = res.admin;
  cloudCache.d1Connected = true;
  await refreshBootstrap();
  notifyUI('adminSignedIn');
  return res.admin;
}

export async function adminLogout(): Promise<void> {
  setToken('');
  cloudCache.adminSignedIn = false;
  cloudCache.adminProfile = null;
  cloudCache.graphs = [];
  cloudCache.admins = [];
  notifyUI('adminSignedOut');
}

export async function saveUserOperatorProfile(profile: Record<string, unknown>): Promise<void> {
  cloudCache.operatorProfile = { ...profile };
  try {
    const serialized = JSON.stringify(profile);
    localStorage.setItem(OPERATOR_PROFILE_KEY, serialized);
    sessionStorage.setItem(OPERATOR_PROFILE_KEY, serialized);
  } catch {
    // ignore
  }
}

export async function clearUserOperatorProfile(): Promise<void> {
  cloudCache.operatorProfile = null;
  try {
    localStorage.removeItem(OPERATOR_PROFILE_KEY);
    sessionStorage.removeItem(OPERATOR_PROFILE_KEY);
  } catch {
    // ignore
  }
}

export async function verifyPersonnelOverride(
  code: string,
  nationalId: string
): Promise<{
  found: boolean;
  deleted?: boolean;
  matched?: boolean;
  record?: Record<string, string>;
}> {
  return apiFetch('/api/personnel/verify', {
    method: 'POST',
    body: JSON.stringify({ code, nationalId }),
  });
}

// --- Graphs & Photos ---
export async function saveGraphRecord(record: Record<string, unknown>): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/graphs', {
    method: 'POST',
    body: JSON.stringify(record),
  });
  return res.id;
}

export async function getAllGraphRecords(): Promise<Array<Record<string, unknown>>> {
  const res = await apiFetch<{ records: Array<Record<string, unknown>> }>('/api/graphs');
  cloudCache.graphs = Array.isArray(res.records) ? res.records : [];
  return [...cloudCache.graphs];
}

export async function updateGraphRecord(record: Record<string, unknown>): Promise<string> {
  const id = String(record.id || '').trim();
  if (!id) return saveGraphRecord(record);
  await apiFetch(`/api/graphs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(record),
  });
  return id;
}

export async function deleteGraphRecord(id: string | number): Promise<void> {
  await apiFetch(`/api/graphs/${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
  });
}

// --- Organization Structure ---
export function getOrgStructure(): OrgStructureData {
  return {
    version: cloudCache.orgStructure.version,
    supervisions: [...cloudCache.orgStructure.supervisions],
    units: cloudCache.orgStructure.units.map((u) => ({
      name: String(u?.name || '').trim(),
      supervision: String(u?.supervision || '').trim(),
      warehouseAssetId: String(u?.warehouseAssetId || '').trim(),
    })),
  };
}

export async function saveOrgStructure(data: Partial<OrgStructureData>): Promise<void> {
  const res = await apiFetch<{ supervisions: string[]; units: OrgUnit[] }>('/api/org-structure', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  cloudCache.orgStructure = {
    version: data.version || ORG_STRUCTURE_VERSION,
    supervisions: res.supervisions || [],
    units: Array.isArray(res.units)
      ? res.units.map((u) => ({
          name: String(u?.name || '').trim(),
          supervision: String(u?.supervision || '').trim(),
          warehouseAssetId: String(u?.warehouseAssetId || '').trim(),
        }))
      : [],
  };
  writeOfflineBootstrapCache({
    orgStructure: cloudCache.orgStructure,
    assets: cloudCache.assets,
    personnelOverrides: cloudCache.personnelOverrides,
  });
  notifyUI('orgStructure');
}

// --- Assets & Rebuildables ---
export async function getAllAssetCatalogItems(): Promise<AssetItem[]> {
  const res = await apiFetch<{ items: AssetItem[] }>('/api/assets');
  cloudCache.assets = Array.isArray(res.items) ? res.items : [];
  return [...cloudCache.assets];
}

export async function saveAssetRebuildableRecord(record: Partial<AssetItem>): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/assets', {
    method: 'POST',
    body: JSON.stringify({ record }),
  });
  await getAllAssetCatalogItems();
  return res.id;
}

export async function saveMultipleAssetRebuildables(records: Array<Partial<AssetItem>>): Promise<void> {
  await apiFetch('/api/assets', {
    method: 'POST',
    body: JSON.stringify({ items: records }),
  });
  await getAllAssetCatalogItems();
}

export async function deleteAssetRebuildableRecord(id: string | number): Promise<void> {
  await apiFetch(`/api/assets/${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
  });
  cloudCache.assets = cloudCache.assets.filter((a) => String(a.id) !== String(id));
}

export interface LocalAssetReplacement {
  actionType?: string;
  assetRecordId?: string;
  asset?: string;
  rebuildable?: string;
  oldRebuildable?: string;
  oldDescription?: string;
  newAssetId?: string;
  newRebuildable?: string;
  transferredToWarehouse?: boolean;
  warehouseAssetId?: string;
  warehouseUnit?: string;
  warehouseSupervision?: string;
  newDescription?: string;
}

export function applyLocalAssetReplacements(replacements: LocalAssetReplacement[]): number {
  if (!Array.isArray(replacements) || replacements.length === 0) return 0;
  let changed = 0;

  const norm = (v: unknown) => String(v || '').trim().toLowerCase();
  const orgUnits = Array.isArray(cloudCache.orgStructure?.units) ? cloudCache.orgStructure!.units : [];
  const whUnitMap = new Map<string, { name: string; supervision: string; warehouseAssetId: string }>();
  for (const u of orgUnits) {
    const code = String(u?.warehouseAssetId || '').trim();
    if (code) {
      whUnitMap.set(code.toUpperCase(), {
        name: String(u?.name || '').trim(),
        supervision: String(u?.supervision || '').trim(),
        warehouseAssetId: code,
      });
    }
  }
  const isWarehouseCode = (assetCode: unknown) => {
    const up = String(assetCode || '').trim().toUpperCase();
    return Boolean(up && (whUnitMap.has(up) || up.startsWith('WH-')));
  };

  for (const rep of replacements) {
    const actionType = String(rep.actionType || '').trim();
    const partCode = String(rep.rebuildable || rep.oldRebuildable || '').trim();
    const partNorm = norm(partCode);
    let srcDesc = String(rep.oldDescription || '').trim();
    const recId = String(rep.assetRecordId || '').trim();
    const isDisassembly = actionType.includes('دمونتاژ') || Boolean(rep.transferredToWarehouse);
    const isAssembly = actionType.includes('مونتاژ') && !isDisassembly;
    const warehouseSrcId = String(rep.warehouseAssetId || '').trim();

    if (isAssembly && warehouseSrcId && partCode) {
      const whNorm = norm(warehouseSrcId);
      const beforeLen = cloudCache.assets.length;
      cloudCache.assets = cloudCache.assets.filter((item) => {
        const isChosenWarehouse = norm(item.asset) === whNorm || (item.assetShort && norm(item.assetShort) === whNorm);
        const isTargetSlotId = recId && String(item.id) === recId;
        if (!isTargetSlotId && isChosenWarehouse && norm(item.rebuildable) === partNorm) {
          return false;
        }
        return true;
      });
      if (cloudCache.assets.length !== beforeLen) {
        changed += beforeLen - cloudCache.assets.length;
      }

      const targetEqAsset = String(rep.asset || '').trim();
      if (targetEqAsset) {
        const targetNormEq = norm(targetEqAsset);
        const targetRows = cloudCache.assets.filter(
          (a) => norm(a.asset) === targetNormEq || (a.assetShort && norm(a.assetShort) === targetNormEq)
        );
        const exactEmptySlot = recId
          ? targetRows.find((a) => String(a.id) === recId && ['', 'au-0000', 'au-00000'].includes(norm(a.rebuildable)))
          : undefined;
        const emptySlot = exactEmptySlot || targetRows.find((a) => ['', 'au-0000', 'au-00000'].includes(norm(a.rebuildable)));
        if (emptySlot) {
          emptySlot.rebuildable = partCode;
          if (!emptySlot.description && srcDesc) emptySlot.description = srcDesc;
          changed += 1;
        } else {
          const tpl = targetRows[0];
          cloudCache.assets.unshift({
            id: `asm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            asset: tpl?.asset || targetEqAsset,
            assetShort: tpl?.assetShort || targetEqAsset,
            rebuildable: partCode,
            description: tpl?.description || srcDesc || 'قطعه مونتاژشده',
            supervision: tpl?.supervision || '',
            unit: tpl?.unit || '',
            importedFromExcel: false,
            createdAt: new Date().toISOString(),
          });
          changed += 1;
        }
      }
      continue;
    }
    const rawNewAsset = String(rep.newAssetId || '').trim();
    const rawNewReb = String(rep.newRebuildable || '').trim();
    let transferred = Boolean(rep.transferredToWarehouse);
    let warehouseAssetId = String(rep.warehouseAssetId || '').trim();

    if (!transferred && isDisassembly && ((rawNewAsset && isWarehouseCode(rawNewAsset)) || (rawNewReb && isWarehouseCode(rawNewReb)))) {
      transferred = true;
      warehouseAssetId = rawNewAsset || rawNewReb;
    }
    if (transferred && !warehouseAssetId) {
      const candidate = rawNewAsset || rawNewReb;
      if (candidate && !['AU-0000', 'AU-00000'].includes(candidate.toUpperCase())) {
        warehouseAssetId = candidate;
      }
    }

    const targetAsset = warehouseAssetId || rawNewAsset || (!['AU-0000', 'AU-00000', ''].includes(rawNewReb.toUpperCase()) ? rawNewReb : '');
    if (!isDisassembly && !targetAsset) continue;
    if (isDisassembly && !partCode && !rep.asset && !rep.assetRecordId) continue;

    const assetNorm = norm(rep.asset);
    const targetNorm = norm(targetAsset);

    let srcSup = '';
    let srcUnit = '';
    let matchedSourceAsset = '';
    let matchedSourceShort = '';

    const sourceItems: typeof cloudCache.assets = [];
    for (const item of cloudCache.assets) {
      const byId = recId && String(item.id) === recId;
      const itemAssetMatches = assetNorm && (norm(item.asset) === assetNorm || (item.assetShort && norm(item.assetShort) === assetNorm));
      const byAssetAndPart = Boolean(itemAssetMatches && partNorm && norm(item.rebuildable) === partNorm);
      if (byId || (!recId && byAssetAndPart) || (recId && sourceItems.length === 0 && byAssetAndPart)) {
        sourceItems.push(item);
      }
    }
    if (sourceItems.length === 0 && !assetNorm && partNorm) {
      const fallback = cloudCache.assets.find((a) => norm(a.rebuildable) === partNorm);
      if (fallback) sourceItems.push(fallback);
    }

    if (sourceItems[0]) {
      if (!srcDesc && sourceItems[0].description) srcDesc = String(sourceItems[0].description).trim();
      if (sourceItems[0].supervision) srcSup = String(sourceItems[0].supervision).trim();
      if (sourceItems[0].unit) srcUnit = String(sourceItems[0].unit).trim();
      matchedSourceAsset = String(sourceItems[0].asset || '').trim();
      matchedSourceShort = String(sourceItems[0].assetShort || '').trim();
    }

    const isRealPart = Boolean(partCode && !['AU-0000', 'AU-00000'].includes(partCode.toUpperCase()));
    const isTargetDifferent = Boolean(
      targetAsset &&
      !['AU-0000', 'AU-00000'].includes(targetAsset.toUpperCase()) &&
      targetNorm !== assetNorm &&
      targetNorm !== norm(matchedSourceAsset) &&
      targetNorm !== norm(matchedSourceShort)
    );

    // ۱. به‌روزرسانی ردیف مبدا
    if (isDisassembly) {
      for (const item of sourceItems) {
        item.rebuildable = 'AU-0000';
        changed += 1;
      }
    } else if (isTargetDifferent) {
      const deleteIds = new Set<string>();
      for (const item of sourceItems) {
        if (isWarehouseCode(item.asset)) {
          deleteIds.add(String(item.id));
        } else {
          item.rebuildable = 'AU-0000';
        }
        changed += 1;
      }
      if (deleteIds.size > 0) {
        cloudCache.assets = cloudCache.assets.filter((a) => !deleteIds.has(String(a.id)));
      }
    }

    // ۲. ثبت قطعه (Rebuildable ثابت) در ASSET ID مقصد یا انبارک بخش
    if (targetAsset && isRealPart && (isDisassembly || isTargetDifferent)) {
      const whMeta = whUnitMap.get(targetAsset.toUpperCase());
      const partDesc = srcDesc || String(rep.newDescription || '').trim() || 'قطعه ثبت‌شده';
      const partSup = String(rep.warehouseSupervision || whMeta?.supervision || srcSup || '').trim();
      const partUnit = String(rep.warehouseUnit || whMeta?.name || srcUnit || '').trim();

      const targetRows = cloudCache.assets.filter(
        (a) => norm(a.asset) === targetNorm || (a.assetShort && norm(a.assetShort) === targetNorm)
      );
      const existingSame = targetRows.find((a) => norm(a.rebuildable) === partNorm);
      if (existingSame) {
        if (!existingSame.description && partDesc) {
          existingSame.description = partDesc;
          changed += 1;
        }
      } else {
        const emptySlot = targetRows.find((a) => ['', 'au-0000', 'au-00000'].includes(norm(a.rebuildable)));
        if (emptySlot) {
          emptySlot.rebuildable = partCode;
          if (!emptySlot.description && partDesc) emptySlot.description = partDesc;
          if (!emptySlot.supervision && partSup) emptySlot.supervision = partSup;
          if (!emptySlot.unit && partUnit) emptySlot.unit = partUnit;
          changed += 1;
        } else {
          const tpl = targetRows[0];
          cloudCache.assets.unshift({
            id: `${transferred ? 'wh' : 'mv'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            asset: tpl?.asset || targetAsset,
            assetShort: tpl?.assetShort || targetAsset,
            rebuildable: partCode,
            description: tpl?.description || partDesc,
            supervision: tpl?.supervision || partSup,
            unit: tpl?.unit || partUnit,
            importedFromExcel: false,
            createdAt: new Date().toISOString(),
          });
          changed += 1;
        }
      }
    }

    // ۳. در صورت مونتاژ قطعه روی تجهیز محل (غیرانبارکی)، حذف قطعه از موجودی انبارک‌ها
    if (!isDisassembly && isRealPart && targetAsset && !isWarehouseCode(targetAsset)) {
      const beforeLen = cloudCache.assets.length;
      cloudCache.assets = cloudCache.assets.filter(
        (a) =>
          !(
            norm(a.rebuildable) === partNorm &&
            isWarehouseCode(a.asset) &&
            norm(a.asset) !== targetNorm
          )
      );
      if (cloudCache.assets.length !== beforeLen) {
        changed += beforeLen - cloudCache.assets.length;
      }
    }
  }

  if (changed > 0) {
    writeOfflineBootstrapCache({
      orgStructure: cloudCache.orgStructure,
      assets: cloudCache.assets,
      personnelOverrides: cloudCache.personnelOverrides,
    });
  }
  return changed;
}

// --- Admins Registry ---
export async function getAdminsList(): Promise<CloudAdminRecord[]> {
  const res = await apiFetch<{ admins: CloudAdminRecord[] }>('/api/admins');
  cloudCache.admins = Array.isArray(res.admins) ? res.admins : [];
  return [...cloudCache.admins];
}

export async function saveAdminUser(admin: Partial<CloudAdminRecord>): Promise<void> {
  await apiFetch('/api/admins', {
    method: 'POST',
    body: JSON.stringify(admin),
  });
  await getAdminsList();
}

export async function deleteAdminUser(username: string): Promise<void> {
  await apiFetch(`/api/admins/${encodeURIComponent(username)}`, {
    method: 'DELETE',
  });
  cloudCache.admins = cloudCache.admins.filter((a) => a.username !== username);
}

// --- Personnel Overrides ---
export async function savePersonnelOverride(
  record: Partial<PersonnelOverrideDoc>,
  action: 'upsert' | 'delete' = 'upsert'
): Promise<void> {
  await apiFetch('/api/personnel-overrides', {
    method: 'POST',
    body: JSON.stringify({ record, action }),
  });
  await refreshBootstrap();
}

export async function resetPersonnelOverrides(): Promise<void> {
  await apiFetch('/api/personnel-overrides', {
    method: 'DELETE',
  });
  cloudCache.personnelOverrides = [];
  notifyUI('personnelOverrides');
}

// --- Full Backup ---
export async function exportFullBackup(): Promise<Record<string, unknown>> {
  return apiFetch('/api/backup');
}

export const CloudDB = {
  getState: () => ({
    ready: cloudCache.ready,
    d1Connected: cloudCache.d1Connected,
    d1ErrorCode: cloudCache.d1ErrorCode,
    d1Error: cloudCache.d1Error,
    signedIn: cloudCache.d1Connected,
    adminSignedIn: cloudCache.adminSignedIn,
    adminProfile: cloudCache.adminProfile,
    operatorProfile: cloudCache.operatorProfile,
    graphs: [...cloudCache.graphs],
    admins: [...cloudCache.admins],
    orgStructure: getOrgStructure(),
    assets: [...cloudCache.assets],
    personnelOverrides: [...cloudCache.personnelOverrides],
  }),
  refreshBootstrap,
  adminLogin,
  adminLogout,
  saveUserOperatorProfile,
  clearUserOperatorProfile,
  verifyPersonnelOverride,
  saveGraphRecord,
  getAllGraphRecords,
  updateGraphRecord,
  deleteGraphRecord,
  getOrgStructure,
  saveOrgStructure,
  getAllAssetCatalogItems,
  saveAssetRebuildableRecord,
  saveMultipleAssetRebuildables,
  deleteAssetRebuildableRecord,
  applyLocalAssetReplacements,
  getAdminsList,
  saveAdminUser,
  deleteAdminUser,
  savePersonnelOverride,
  resetPersonnelOverrides,
  exportFullBackup,
};

declare global {
  interface Window {
    CloudDB: typeof CloudDB;
  }
}

window.CloudDB = CloudDB;

void (async () => {
  await restoreAdminSession();
  await refreshBootstrap();
})();
