// =============================================================================
// Cloudflare Worker Backend (Cloudflare D1 Database + Photo Storage + Static Assets)
// سامانه ثبت فعالیت‌ها - نسخه 3.3.0
// =============================================================================

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<{ success: boolean; meta?: Record<string, unknown> }>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<Array<{ results?: T[]; success: boolean }>>;
}

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  DB?: D1Database;
  ASSETS: AssetsFetcher;
}

interface AdminPermissions {
  orgManage: boolean;
  adminManage: boolean;
  backup: boolean;
  personnelManage: boolean;
  assetRebuildable: boolean;
}

interface AdminSession {
  username: string;
  fullName: string;
  supervision: string;
  unit: string;
  isSuperAdmin: boolean;
  permissions: AdminPermissions;
}

const APP_VERSION = '3.3.17';
const ORG_STRUCTURE_VERSION = 'v3_telecom_tech_workshops';

const DEFAULT_SUPERVISIONS = [
  'سرپرستی مخابرات',
  'سرپرستی خدمات فنی',
  'سرپرستی اتوماسیون کارگاه ها',
];

const DEFAULT_UNITS = [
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

const DEFAULT_ASSETS = [
  {
    id: 'def_41030DEMO_SD14',
    asset: '41030DEMO',
    assetShort: '',
    rebuildable: 'SD#14',
    description: 'دتکتور دوداتاق برق  سرپرستی مخابرات   واحد:واحد اعلام حریق',
    supervision: 'سرپرستی مخابرات',
    unit: 'واحد اعلام حریق',
    createdAt: '2026-09-30T00:00:00.000Z',
    importedFromExcel: false,
  },
  {
    id: 'def_14031DEM0_HD15',
    asset: '14031DEM0',
    assetShort: '',
    rebuildable: 'HD#15',
    description: 'دتکتور حرارت اتاق برق  سرپریتی مخابرات   واحد اعلام حریق',
    supervision: 'سرپرستی مخابرات',
    unit: 'واحد اعلام حریق',
    createdAt: '2026-09-30T00:00:00.000Z',
    importedFromExcel: false,
  },
];

const AB_EXCEL_ASSETS = [
  { id: 'ab_row_04_AU_320001', asset: 'EP-OP-02-CAM-01', assetShort: 'EP-OP-02', rebuildable: 'AU-320001', description: 'دوربین سالن تعمیر گاه مکانیک کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_05_AU_320002', asset: 'EP-OP-02-CAM-02', assetShort: 'EP-OP-02', rebuildable: 'AU-320002', description: 'دوربین ضلع شمال غربی ساختمان تعمیر گاه مکانیک کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_06_AU_320003', asset: 'EP-OP-02-CAM-03', assetShort: 'EP-OP-02', rebuildable: 'AU-320003', description: 'دوربین سمت شمال شرقی ساختمان تعمیر گاه مکانیک کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_07_AU_320004', asset: 'EP-OP-05-CAM-01', assetShort: 'EP-OP-05', rebuildable: 'AU-320004', description: 'دوربین پمپ های هیدروژن پلنت کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_08_AU_320005', asset: 'EP-OP-05-CAM-02', assetShort: 'EP-OP-05', rebuildable: 'AU-320005', description: 'دوربین ضلع شمال غربی ساختمان هیدروژن پلنت کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_09_AU_320006', asset: 'EP-OP-05-CAM-03', assetShort: 'EP-OP-05', rebuildable: 'AU-320006', description: 'دوربین سالن الکترو لیزر کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_10_AU_320007', asset: 'EP-OP-05-CAM-04', assetShort: 'EP-OP-05', rebuildable: 'AU-320007', description: 'دوربین درب ورودی ضلع شمال شرقی ساختمان هیدروژن پلنت  کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_11_AU_320008', asset: 'EP-OP-05-CAM-05', assetShort: 'EP-OP-05', rebuildable: 'AU-320008', description: 'دوربین ضلع جنوب شرقی ساختمان هیدروژن پلنت تانک H2-N2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_12_AU_320016', asset: 'EP-OP-20-CAM-01', assetShort: 'EP-OP-20', rebuildable: 'AU-320016', description: 'دوربین کنار جاده سمت سرباره کنورتور کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_13_AU_320017', asset: 'EP-OP-09-CAM-01', assetShort: 'EP-OP-09', rebuildable: 'AU-320017', description: 'دوربین پایپ رک شمال محوطه اکومولاتور کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_14_AU_320018', asset: 'EP-OP-09-CAM-02', assetShort: 'EP-OP-09', rebuildable: 'AU-320018', description: 'دوربین پایپ رک جنوب شرقی محوطه اکومولاتور کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_15_AU_320019', asset: 'EP-OP-09-CAM-03', assetShort: 'EP-OP-09', rebuildable: 'AU-320019', description: 'دوربین پایپ رک شمال محوطه اکومولاتور برج خنک کننده کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_16_AU_320020', asset: 'EP-OP-09-CAM-04', assetShort: 'EP-OP-09', rebuildable: 'AU-320020', description: 'دوربین اسکروبر1-2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_17_AU_320021', asset: 'EP-OP-09-CAM-05', assetShort: 'EP-OP-09', rebuildable: 'AU-320021', description: 'دوربین طرح نسیم کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_18_AU_320022', asset: 'EP-OP-09-CAM-06', assetShort: 'EP-OP-09', rebuildable: 'AU-320022', description: 'دوربین اطفاء حریق کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_19_AU_320023', asset: 'EP-OP-09-CAM-07', assetShort: 'EP-OP-09', rebuildable: 'AU-320023', description: 'دوربین اسکروبر3-6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_20_AU_320024', asset: 'EP-OP-28-CAM-01', assetShort: 'EP-OP-28', rebuildable: 'AU-320024', description: 'دوربین SEAH8 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_21_AU_320025', asset: 'EP-OP-28-CAM-02', assetShort: 'EP-OP-28', rebuildable: 'AU-320025', description: 'دوربینSEAH7 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_22_AU_320026', asset: 'EP-OP-28-CAM-03', assetShort: 'EP-OP-28', rebuildable: 'AU-320026', description: 'دوربین 9RP همکف ورودی   K250  کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_23_AU_320027', asset: 'EP-OP-28-CAM-04', assetShort: 'EP-OP-28', rebuildable: 'AU-320027', description: 'دوربین طبقه اول  سالن کمپرسور خانه  K250-6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_24_AU_320028', asset: 'EP-OP-28-CAM-05', assetShort: 'EP-OP-28', rebuildable: 'AU-320028', description: 'دوربین طبقه اول  سالن کمپرسور خانه  K250-1  کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_25_AU_320029', asset: 'EP-OP-28-CAM-06', assetShort: 'EP-OP-28', rebuildable: 'AU-320029', description: 'دوربین اتاق فرمان  کمپرسور خانه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_26_AU_320030', asset: 'EP-OP-04-CAM-01', assetShort: 'EP-OP-04', rebuildable: 'AU-320030', description: 'دوربین اتاق فرمان توسعه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_27_AU_320031', asset: 'EP-OP-04-CAM-02', assetShort: 'EP-OP-04', rebuildable: 'AU-320031', description: 'دوربین KTK7 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_28_AU_320032', asset: 'EP-OP-04-CAM-03', assetShort: 'EP-OP-04', rebuildable: 'AU-320032', description: 'دوربین سالن پاور سنتر کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_29_AU_320033', asset: 'EP-OP-04-CAM-04', assetShort: 'EP-OP-04', rebuildable: 'AU-320033', description: 'دوربین اتاق  PLC توسعه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_30_AU_320034', asset: 'EP-OP-04-CAM-05', assetShort: 'EP-OP-04', rebuildable: 'AU-320034', description: 'دوربین اتاق والو B1 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_31_AU_320035', asset: 'EP-OP-04-CAM-06', assetShort: 'EP-OP-04', rebuildable: 'AU-320035', description: 'دوربین پمپ های H3-H4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_32_AU_320036', asset: 'EP-OP-04-CAM-07', assetShort: 'EP-OP-04', rebuildable: 'AU-320036', description: 'دوربین k1700_1&2&3&4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_33_AU_320037', asset: 'EP-OP-04-CAM-08', assetShort: 'EP-OP-04', rebuildable: 'AU-320037', description: 'دوربین TD1&2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_34_AU_320038', asset: 'EP-OP-04-CAM-09', assetShort: 'EP-OP-04', rebuildable: 'AU-320038', description: 'دوربین درب ورودی ضلع شمال شرقی ساختمان توسعه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_35_AU_320039', asset: 'EP-OP-04-CAM-10', assetShort: 'EP-OP-04', rebuildable: 'AU-320039', description: 'دوربین KTK_5&6&7 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_36_AU_320040', asset: 'EP-OP-01-CAM-01', assetShort: 'EP-OP-01', rebuildable: 'AU-320040', description: 'راهرو ضلع شرقی اتاق فرمان 1 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_37_AU_320041', asset: 'EP-OP-01-CAM-02', assetShort: 'EP-OP-01', rebuildable: 'AU-320041', description: 'ضلع شرقی اتاق فرمان 1 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_38_AU_320042', asset: 'EP-OP-01-CAM-03', assetShort: 'EP-OP-01', rebuildable: 'AU-320042', description: 'دوربین درب ورودی سمت جنوب غربی ساختمان کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_39_AU_320043', asset: 'EP-OP-01-CAM-04', assetShort: 'EP-OP-01', rebuildable: 'AU-320043', description: 'دوربین بلوک 1&2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_40_AU_320044', asset: 'EP-OP-01-CAM-05', assetShort: 'EP-OP-01', rebuildable: 'AU-320044', description: 'دوربین ضلع شمال 5RP کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_41_AU_320045', asset: 'EP-OP-01-CAM-06', assetShort: 'EP-OP-01', rebuildable: 'AU-320045', description: 'دوربین ضلع شرق 5RP کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_42_AU_320046', asset: 'EP-OP-01-CAM-07', assetShort: 'EP-OP-01', rebuildable: 'AU-320046', description: 'اتاق پشت ویدئو وال کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_43_AU_320047', asset: 'EP-OP-01-CAM-08', assetShort: 'EP-OP-01', rebuildable: 'AU-320047', description: 'دوربین راهرو ضلع غربی اتاق فرمان 2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_44_AU_320048_1', asset: 'EP-OP-01-CAM-09', assetShort: 'EP-OP-01', rebuildable: 'AU-320048', description: '15کارگاه اکسیژن RPدوربین', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_45_AU_320048_2', asset: 'EP-OP-01-CAM-10', assetShort: 'EP-OP-01', rebuildable: 'AU-320048', description: 'دوربین ضلع غربی اتاق فرمان 2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_46_AU_320050', asset: 'EP-OP-01-CAM-11', assetShort: 'EP-OP-01', rebuildable: 'AU-320050', description: 'دوربین ضلع شرقی اتاق فرمان 2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_47_AU_320051', asset: 'EP-OP-01-CAM-12', assetShort: 'EP-OP-01', rebuildable: 'AU-320051', description: 'دوربین ضلع جنوب دماگ کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_48_AU_300052', asset: 'EP-OP-01-CAM-13', assetShort: 'EP-OP-01', rebuildable: 'AU-300052', description: 'دوربین درب ورودی سمت جنوب شرقی ساختمان کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_49_AU_300053', asset: 'EP-OP-01-CAM-14', assetShort: 'EP-OP-01', rebuildable: 'AU-300053', description: 'دوربین SEAHسامسونگ کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_50_AU_300054', asset: 'EP-OP-01-CAM-15', assetShort: 'EP-OP-01', rebuildable: 'AU-300054', description: 'دوربین3PKK کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_51_AU_300055', asset: 'EP-OP-01-CAM-16', assetShort: 'EP-OP-01', rebuildable: 'AU-300055', description: 'دوربین ضلع غرب بلوک 6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_52_AU_300056', asset: 'EP-OP-01-CAM-17', assetShort: 'EP-OP-01', rebuildable: 'AU-300056', description: 'دوربین ضلع غرب بلوک 5 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_53_AU_300057', asset: 'EP-OP-01-CAM-18', assetShort: 'EP-OP-01', rebuildable: 'AU-300057', description: 'دوربین ضلع غرب بلوک 3 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_54_AU_300058', asset: 'EP-OP-01-CAM-19', assetShort: 'EP-OP-01', rebuildable: 'AU-300058', description: 'دوربین ضلع شرق بلوک 6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_55_AU_300059', asset: 'EP-OP-01-CAM-20', assetShort: 'EP-OP-01', rebuildable: 'AU-300059', description: 'دوربین ضلع غرب بلوک 4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_56_AU_300060', asset: 'EP-OP-01-CAM-21', assetShort: 'EP-OP-01', rebuildable: 'AU-300060', description: 'دوربین ضلع شمال دماگ کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_57_AU_300061', asset: 'EP-OP-01-CAM-22', assetShort: 'EP-OP-01', rebuildable: 'AU-300061', description: 'دوربین ضلع شرق بلوک 4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
  { id: 'ab_row_58_AU_300062', asset: 'EP-OP-01-CAM-23', assetShort: 'EP-OP-01', rebuildable: 'AU-300062', description: 'دوربین ضلع شرق بلوک 5 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری' },
];

const BUILTIN_SUPER_ADMINS = [
  {
    username: 'admin',
    fullName: 'احسان ابوالقاسمی (مدیر نرم افزار )',
    defaultPass: 'ehsan2559',
    supervision: 'کل سرپرستی‌ها',
    unit: 'کل واحدها',
  },
  {
    username: '417734',
    fullName: 'مهندس محسن جعفری (مدیراتوماسیون و ارتباطات )',
    defaultPass: '3344',
    supervision: 'کل سرپرستی‌ها',
    unit: 'کل واحدها',
  },
  {
    username: '417737',
    fullName: 'مهندس محسن جعفری (مدیراتوماسیون و ارتباطات )',
    defaultPass: '3344',
    supervision: 'کل سرپرستی‌ها',
    unit: 'کل واحدها',
  },
];

let schemaPromise: Promise<void> | null = null;
let cachedAuthSecret: string | null = null;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function sStr(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function sInt(val: unknown, min = 0, max = 999999999): number {
  const n = Math.trunc(Number(val) || 0);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function toEnglishDigits(str: string): string {
  return String(str || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function makeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '_');
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const hex = await sha256Hex(`${salt}:${password}`);
  return `sha256$${salt}$${hex}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  if (storedHash.startsWith('sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const actualHex = await sha256Hex(`${salt}:${password}`);
    return actualHex === expectedHex;
  }
  return password === storedHash;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function signAdminToken(username: string, secret: string): Promise<string> {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const payloadBytes = new TextEncoder().encode(JSON.stringify({ u: username, exp }));
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

async function verifyTokenUsername(token: string, secret: string): Promise<string | null> {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = fromBase64Url(sigB64);
    const ok = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payloadB64));
    if (!ok) return null;
    const payloadJson = new TextDecoder().decode(fromBase64Url(payloadB64));
    const parsed = JSON.parse(payloadJson) as { u?: string; exp?: number };
    if (!parsed.u || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed.u;
  } catch {
    return null;
  }
}

async function ensureDatabaseReady(db: D1Database): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const ddl = [
        `CREATE TABLE IF NOT EXISTS system_config (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS org_structure (id TEXT PRIMARY KEY, version TEXT NOT NULL, supervisions_json TEXT NOT NULL, units_json TEXT NOT NULL, updated_at TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS admins (username TEXT PRIMARY KEY, full_name TEXT NOT NULL, password_hash TEXT NOT NULL, supervision TEXT NOT NULL, unit TEXT NOT NULL, is_super_admin INTEGER NOT NULL DEFAULT 0, permissions_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, asset TEXT NOT NULL, asset_short TEXT NOT NULL DEFAULT '', rebuildable TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', supervision TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '', imported_from_excel INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS personnel_overrides (code TEXT PRIMARY KEY, action TEXT NOT NULL, name TEXT NOT NULL, national_id TEXT NOT NULL DEFAULT '', mobile TEXT NOT NULL DEFAULT '', management TEXT NOT NULL DEFAULT '', supervision TEXT NOT NULL DEFAULT '', service_unit TEXT NOT NULL DEFAULT '', job_title TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS graphs (id TEXT PRIMARY KEY, timestamp INTEGER NOT NULL, jalali_date TEXT NOT NULL DEFAULT '', jalali_time TEXT NOT NULL DEFAULT '', jalali_full TEXT NOT NULL DEFAULT '', operator_json TEXT NOT NULL, asett TEXT NOT NULL DEFAULT '', rebuildable TEXT NOT NULL DEFAULT 'نامشخص', report_notes TEXT NOT NULL DEFAULT '', activity_type TEXT NOT NULL DEFAULT '', activities_json TEXT NOT NULL DEFAULT '[]', conditional_fields_json TEXT NOT NULL DEFAULT '{}', colleagues_json TEXT NOT NULL DEFAULT '[]', location_json TEXT NOT NULL DEFAULT '{}', duration_hours INTEGER NOT NULL DEFAULT 0, duration_minutes INTEGER NOT NULL DEFAULT 0, duration_seconds INTEGER NOT NULL DEFAULT 0, duration_total_seconds INTEGER NOT NULL DEFAULT 0, duration_formatted TEXT NOT NULL DEFAULT '', duration_digital TEXT NOT NULL DEFAULT '', duration_method TEXT NOT NULL DEFAULT 'دستی', sync_status TEXT NOT NULL DEFAULT 'synced', synced_at TEXT, photo_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
        `CREATE INDEX IF NOT EXISTS idx_graphs_timestamp ON graphs(timestamp DESC)`,
        `CREATE TABLE IF NOT EXISTS graph_photos (id TEXT PRIMARY KEY, graph_id TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, mime_type TEXT NOT NULL DEFAULT 'image/jpeg', data_url TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
        `CREATE INDEX IF NOT EXISTS idx_graph_photos_graph_id ON graph_photos(graph_id, sort_order)`,
      ];
      await db.batch(ddl.map((q) => db.prepare(q)));

      // مهاجرت خودکار ستون asset_short برای دیتابیس‌های قبلی
      try {
        const tableInfo = await db.prepare(`PRAGMA table_info(assets)`).all<{ name: string }>();
        const hasAssetShort = (tableInfo.results || []).some((c) => String(c.name) === 'asset_short');
        if (!hasAssetShort) {
          await db.prepare(`ALTER TABLE assets ADD COLUMN asset_short TEXT NOT NULL DEFAULT ''`).run();
        }
      } catch (migErr) {
        console.warn('asset_short column migration note:', migErr);
      }

      const now = new Date().toISOString();

      // 1. Auth HMAC Secret
      const secretRow = await db.prepare(`SELECT value FROM system_config WHERE key = 'auth_secret'`).first<{ value: string }>();
      if (secretRow?.value) {
        cachedAuthSecret = secretRow.value;
      } else {
        const newSecret = `${crypto.randomUUID()}_${crypto.randomUUID()}`;
        await db.prepare(`INSERT OR IGNORE INTO system_config (key, value) VALUES ('auth_secret', ?)`).bind(newSecret).run();
        const check = await db.prepare(`SELECT value FROM system_config WHERE key = 'auth_secret'`).first<{ value: string }>();
        cachedAuthSecret = check?.value || newSecret;
      }

      // 2. Default Org Structure
      const orgRow = await db.prepare(`SELECT id FROM org_structure WHERE id = 'main'`).first<{ id: string }>();
      if (!orgRow) {
        await db
          .prepare(
            `INSERT OR IGNORE INTO org_structure (id, version, supervisions_json, units_json, updated_at) VALUES ('main', ?, ?, ?, ?)`
          )
          .bind(ORG_STRUCTURE_VERSION, JSON.stringify(DEFAULT_SUPERVISIONS), JSON.stringify(DEFAULT_UNITS), now)
          .run();
      }

      // 3. Built-in Super Admins
      const fullPerms: AdminPermissions = {
        orgManage: true,
        adminManage: true,
        backup: true,
        personnelManage: true,
        assetRebuildable: true,
      };
      for (const adm of BUILTIN_SUPER_ADMINS) {
        const existing = await db.prepare(`SELECT username FROM admins WHERE username = ?`).bind(adm.username).first<{ username: string }>();
        if (!existing) {
          const pwHash = await hashPassword(adm.defaultPass);
          await db
            .prepare(
              `INSERT OR IGNORE INTO admins (username, full_name, password_hash, supervision, unit, is_super_admin, permissions_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
            )
            .bind(adm.username, adm.fullName, pwHash, adm.supervision, adm.unit, JSON.stringify(fullPerms), now, now)
            .run();
        }
      }

      // 4. Default Asset Catalog (seed once)
      const seededRow = await db.prepare(`SELECT value FROM system_config WHERE key = 'assets_seeded'`).first<{ value: string }>();
      if (!seededRow) {
        const countRow = await db.prepare(`SELECT COUNT(*) AS cnt FROM assets`).first<{ cnt: number }>();
        if ((countRow?.cnt || 0) === 0) {
          const stmts = DEFAULT_ASSETS.map((item) =>
            db
              .prepare(
                `INSERT OR IGNORE INTO assets (id, asset, asset_short, rebuildable, description, supervision, unit, imported_from_excel, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .bind(
                item.id,
                item.asset,
                item.assetShort || '',
                item.rebuildable,
                item.description,
                item.supervision,
                item.unit,
                item.importedFromExcel ? 1 : 0,
                item.createdAt
              )
          );
          await db.batch(stmts);
        }
        await db.prepare(`INSERT OR IGNORE INTO system_config (key, value) VALUES ('assets_seeded', '1')`).run();
      }

      // 5. Seed / Upgrade ab.xlsx Asset Catalog (one-time migration)
      const abSeededRow = await db.prepare(`SELECT value FROM system_config WHERE key = 'assets_ab_seeded_v1'`).first<{ value: string }>();
      if (!abSeededRow) {
        const existingAssetsRes = await db
          .prepare(`SELECT id, asset, asset_short, rebuildable, description FROM assets`)
          .all<{ id: string; asset: string; asset_short: string; rebuildable: string; description: string }>();
        const existingAssets = existingAssetsRes.results || [];
        const normTxt = (v: unknown) => String(v || '').trim().toLowerCase();
        const abStmts: D1PreparedStatement[] = [];
        const baseTs = Date.parse('2026-10-01T00:00:00.000Z');

        AB_EXCEL_ASSETS.forEach((item, idx) => {
          const targetAssetNorm = normTxt(item.asset);
          const targetShortNorm = normTxt(item.assetShort);
          const targetRebNorm = normTxt(item.rebuildable);

          const fullMatch = existingAssets.find(
            (e) => normTxt(e.asset) === targetAssetNorm && normTxt(e.rebuildable) === targetRebNorm
          );
          if (fullMatch) {
            if (!String(fullMatch.asset_short || '').trim()) {
              abStmts.push(
                db.prepare(`UPDATE assets SET asset_short = ? WHERE id = ?`).bind(item.assetShort, fullMatch.id)
              );
            }
            return;
          }

          const shortMatch = existingAssets.find(
            (e) => normTxt(e.asset) === targetShortNorm && normTxt(e.rebuildable) === targetRebNorm
          );
          if (shortMatch) {
            abStmts.push(
              db
                .prepare(`UPDATE assets SET asset = ?, asset_short = ?, description = COALESCE(NULLIF(?, ''), description) WHERE id = ?`)
                .bind(item.asset, item.assetShort, item.description, shortMatch.id)
            );
            return;
          }

          const createdIso = new Date(baseTs + idx * 1000).toISOString();
          abStmts.push(
            db
              .prepare(
                `INSERT OR IGNORE INTO assets (id, asset, asset_short, rebuildable, description, supervision, unit, imported_from_excel, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
              )
              .bind(
                item.id,
                item.asset,
                item.assetShort,
                item.rebuildable,
                item.description,
                item.supervision,
                item.unit,
                createdIso
              )
          );
        });

        for (let i = 0; i < abStmts.length; i += 40) {
          await db.batch(abStmts.slice(i, i + 40));
        }
        await db.prepare(`INSERT OR IGNORE INTO system_config (key, value) VALUES ('assets_ab_seeded_v1', '1')`).run();
      }
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

async function getAuthSecret(db: D1Database): Promise<string> {
  if (cachedAuthSecret) return cachedAuthSecret;
  const row = await db.prepare(`SELECT value FROM system_config WHERE key = 'auth_secret'`).first<{ value: string }>();
  if (row?.value) {
    cachedAuthSecret = row.value;
    return row.value;
  }
  throw new Error('AUTH_SECRET_NOT_READY');
}

function mapAdminRow(row: Record<string, unknown>): AdminSession {
  const perms = safeParseJson<Partial<AdminPermissions>>(row.permissions_json, {});
  const isSuper = Number(row.is_super_admin) === 1 || String(row.username) === 'admin' || String(row.username) === '417734' || String(row.username) === '417737';
  return {
    username: String(row.username || ''),
    fullName: String(row.full_name || row.username || ''),
    supervision: String(row.supervision || 'همه سرپرستی‌ها'),
    unit: String(row.unit || 'همه واحدها'),
    isSuperAdmin: isSuper,
    permissions: {
      orgManage: isSuper || Boolean(perms.orgManage),
      adminManage: isSuper || Boolean(perms.adminManage),
      backup: isSuper || Boolean(perms.backup),
      personnelManage: isSuper || Boolean(perms.personnelManage),
      assetRebuildable: isSuper || perms.assetRebuildable !== false,
    },
  };
}

async function getAuthenticatedAdmin(request: Request, db: D1Database): Promise<AdminSession | null> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const secret = await getAuthSecret(db);
  const username = await verifyTokenUsername(token, secret);
  if (!username) return null;
  const row = await db.prepare(`SELECT * FROM admins WHERE username = ?`).bind(username.toLowerCase()).first();
  if (!row) return null;
  return mapAdminRow(row);
}

function hasAdminModule(admin: AdminSession | null, moduleKey: keyof AdminPermissions): boolean {
  if (!admin) return false;
  if (admin.isSuperAdmin || admin.username === 'admin' || admin.username === '417734' || admin.username === '417737') {
    return true;
  }
  return Boolean(admin.permissions[moduleKey]);
}

function parseDataUrl(dataUrl: string): { mimeType: string; bytes: Uint8Array<ArrayBuffer> } | null {
  const match = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mimeType = match[1] || 'image/jpeg';
  const b64 = match[2];
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return { mimeType, bytes };
}

function mapGraphRow(row: Record<string, unknown>, photoUrls: string[]) {
  return {
    id: String(row.id),
    timestamp: Number(row.timestamp) || 0,
    jalaliDate: String(row.jalali_date || ''),
    jalaliTime: String(row.jalali_time || ''),
    jalaliFull: String(row.jalali_full || ''),
    operator: safeParseJson(row.operator_json, {}),
    asett: String(row.asett || ''),
    rebuildable: String(row.rebuildable || 'نامشخص'),
    reportNotes: String(row.report_notes || ''),
    activityType: String(row.activity_type || ''),
    activities: safeParseJson(row.activities_json, []),
    conditionalFields: safeParseJson(row.conditional_fields_json, {}),
    colleagues: safeParseJson(row.colleagues_json, []),
    location: safeParseJson(row.location_json, {}),
    durationHours: Number(row.duration_hours) || 0,
    durationMinutes: Number(row.duration_minutes) || 0,
    durationSeconds: Number(row.duration_seconds) || 0,
    durationTotalSeconds: Number(row.duration_total_seconds) || 0,
    durationFormatted: String(row.duration_formatted || ''),
    durationDigital: String(row.duration_digital || ''),
    durationMethod: String(row.duration_method || 'دستی'),
    syncStatus: String(row.sync_status || 'synced'),
    syncedAt: row.synced_at ? String(row.synced_at) : null,
    photos: photoUrls,
    photo: photoUrls.length > 0 ? photoUrls[0] : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

async function readGraphsWithPhotoUrls(db: D1Database, includeDataUrls = false) {
  const gRes = await db.prepare(`SELECT * FROM graphs ORDER BY timestamp DESC`).all();
  const pRes = includeDataUrls
    ? await db.prepare(`SELECT id, graph_id, sort_order, data_url FROM graph_photos ORDER BY sort_order ASC`).all()
    : await db.prepare(`SELECT id, graph_id, sort_order FROM graph_photos ORDER BY sort_order ASC`).all();

  const photoMap = new Map<string, string[]>();
  for (const p of pRes.results) {
    const gid = String(p.graph_id);
    const list = photoMap.get(gid) || [];
    list.push(includeDataUrls ? String(p.data_url) : `/api/photos/${encodeURIComponent(String(p.id))}`);
    photoMap.set(gid, list);
  }

  return gRes.results.map((r) => mapGraphRow(r, photoMap.get(String(r.id)) || []));
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (!env.DB) {
    return json(
      {
        ok: false,
        code: 'D1_NOT_BOUND',
        error: 'دیتابیس کلادفلر (D1 Binding با نام DB) هنوز به این Worker متصل نشده است.',
      },
      503
    );
  }

  const db = env.DB;
  await ensureDatabaseReady(db);

  const path = url.pathname;
  const method = request.method.toUpperCase();

  // 1. Health check
  if (path === '/api/health' && method === 'GET') {
    return json({ ok: true, backend: 'cloudflare-d1', version: APP_VERSION, d1Connected: true });
  }

  // 2. Serve stored photos directly from D1
  if (path.startsWith('/api/photos/') && method === 'GET') {
    const photoId = decodeURIComponent(path.slice('/api/photos/'.length)).trim();
    if (!photoId) return new Response('Not Found', { status: 404 });
    const row = await db
      .prepare(`SELECT mime_type, data_url FROM graph_photos WHERE id = ?`)
      .bind(photoId)
      .first<{ mime_type: string; data_url: string }>();
    if (!row || !row.data_url) return new Response('Not Found', { status: 404 });
    const parsed = parseDataUrl(row.data_url);
    if (!parsed) return new Response('Invalid Image', { status: 500 });
    return new Response(parsed.bytes, {
      status: 200,
      headers: {
        'Content-Type': row.mime_type || parsed.mimeType || 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  }

  // 3. Bootstrap public catalog + org structure + non-PII personnel directory overrides
  if (path === '/api/bootstrap' && method === 'GET') {
    const orgRow = await db.prepare(`SELECT * FROM org_structure WHERE id = 'main'`).first();
    const assetRows = await db.prepare(`SELECT * FROM assets ORDER BY created_at ASC`).all();
    const admin = await getAuthenticatedAdmin(request, db);
    const canSeeFullPersonnel = hasAdminModule(admin, 'personnelManage');
    const pRows = await db.prepare(`SELECT * FROM personnel_overrides ORDER BY updated_at DESC`).all();

    return json({
      ok: true,
      version: APP_VERSION,
      orgStructure: {
        version: String(orgRow?.version || ORG_STRUCTURE_VERSION),
        supervisions: safeParseJson<string[]>(orgRow?.supervisions_json, [...DEFAULT_SUPERVISIONS]),
        units: safeParseJson<Array<{ name?: string; supervision?: string; warehouseAssetId?: string }>>(
          orgRow?.units_json,
          [...DEFAULT_UNITS]
        )
          .map((u) => ({
            name: sStr(u?.name, 150),
            supervision: sStr(u?.supervision, 150),
            warehouseAssetId: sStr(u?.warehouseAssetId, 150),
          }))
          .filter((u) => u.name.length > 0),
      },
      assets: assetRows.results.map((r) => ({
        id: String(r.id),
        asset: String(r.asset || ''),
        assetShort: String(r.asset_short || ''),
        rebuildable: String(r.rebuildable || ''),
        description: String(r.description || ''),
        supervision: String(r.supervision || ''),
        unit: String(r.unit || ''),
        importedFromExcel: Number(r.imported_from_excel) === 1,
        createdAt: String(r.created_at || ''),
      })),
      personnelOverrides: pRows.results.map((r) => ({
        code: String(r.code),
        action: String(r.action),
        name: String(r.name),
        nationalId: canSeeFullPersonnel ? String(r.national_id || '') : '',
        mobile: canSeeFullPersonnel ? String(r.mobile || '') : '',
        management: String(r.management || 'مدیریت اتوماسیون و ارتباطات'),
        supervision: String(r.supervision || ''),
        serviceUnit: String(r.service_unit || ''),
        jobTitle: String(r.job_title || ''),
      })),
    });
  }

  // 4. Verify technician personnel credentials against D1 overrides (if added/updated in Admin Panel)
  if (path === '/api/personnel/verify' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { code?: string; nationalId?: string };
    const code = toEnglishDigits(sStr(body.code, 32)).replace(/\D/g, '');
    const nid = toEnglishDigits(sStr(body.nationalId, 20)).replace(/\D/g, '');
    if (!code) return json({ ok: false, error: 'کد پرسنلی نامعتبر است' }, 400);
    const row = await db.prepare(`SELECT * FROM personnel_overrides WHERE code = ?`).bind(code).first();
    if (!row) return json({ ok: true, found: false });
    if (String(row.action) === 'delete') return json({ ok: true, found: true, deleted: true });
    const storedNid = toEnglishDigits(String(row.national_id || '')).replace(/\D/g, '');
    const nidMatch = !storedNid || storedNid === nid;
    if (!nidMatch) return json({ ok: true, found: true, matched: false });
    return json({
      ok: true,
      found: true,
      matched: true,
      record: {
        code: String(row.code),
        name: String(row.name),
        nationalId: storedNid,
        mobile: String(row.mobile || ''),
        management: String(row.management || 'مدیریت اتوماسیون و ارتباطات'),
        supervision: String(row.supervision || ''),
        serviceUnit: String(row.service_unit || ''),
        jobTitle: String(row.job_title || ''),
      },
    });
  }

  // 5. Admin Authentication
  if (path === '/api/auth/admin-login' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
    const username = sStr(body.username, 64).toLowerCase();
    const password = String(body.password || '');
    if (!username || !password) {
      return json({ ok: false, error: 'نام کاربری و رمز عبور الزامی است' }, 400);
    }

    const row = await db.prepare(`SELECT * FROM admins WHERE username = ?`).bind(username).first();
    if (!row) {
      return json({ ok: false, error: 'نام کاربری یا رمز عبور نادرست است' }, 401);
    }

    const storedHash = String(row.password_hash || '');
    let valid = await verifyPassword(password, storedHash);
    if (!valid && (username === 'admin' || username === '417734' || username === '417737')) {
      const builtin = BUILTIN_SUPER_ADMINS.find((b) => b.username === username);
      if (builtin && password.toLowerCase() === builtin.defaultPass.toLowerCase() && storedHash === '') {
        valid = true;
      }
    }
    // Case-insensitive match only for legacy 'admin' default password if stored as exact lowercase
    if (!valid && username === 'admin' && password.toLowerCase() === 'ehsan2559') {
      valid = await verifyPassword('ehsan2559', storedHash);
    }

    if (!valid) {
      return json({ ok: false, error: 'نام کاربری یا رمز عبور نادرست است' }, 401);
    }

    const secret = await getAuthSecret(db);
    const token = await signAdminToken(username, secret);
    const admin = mapAdminRow(row);
    return json({ ok: true, token, admin });
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!admin) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    return json({ ok: true, admin });
  }

  // 6. Graphs (Activity Reports + Photos)
  if (path === '/api/graphs' && method === 'GET') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!admin) return json({ ok: false, error: 'نیاز به ورود مدیر دارید' }, 401);
    const rows = await readGraphsWithPhotoUrls(db, false);
    return json({ ok: true, records: rows });
  }

  if (path === '/api/graphs' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const now = new Date().toISOString();
    const requestedId = sStr(body.id || body.offlineId, 80);
    const id = /^graph_[a-zA-Z0-9_-]{6,64}$/.test(requestedId) ? requestedId : makeId('graph');

    const existing = await db.prepare('SELECT id, synced_at FROM graphs WHERE id = ?').bind(id).first<{ id: string; synced_at: string | null }>();
    if (existing) {
      return json({ ok: true, id: existing.id, duplicate: true, syncedAt: existing.synced_at || now, photos: [] });
    }

    const rawPhotos = Array.isArray(body.photos)
      ? body.photos
      : body.photo
        ? [body.photo]
        : [];
    const cleanPhotos = rawPhotos
      .map((p) => String(p || '').trim())
      .filter((p) => p.startsWith('data:image/') && p.length <= 1500000)
      .slice(0, 5);

    const rawOp = (body.operator || {}) as Record<string, unknown>;
    const operatorJson = JSON.stringify({
      personnelId: sStr(rawOp.personnelId || rawOp.code || '0', 32),
      firstName: sStr(rawOp.firstName, 80),
      lastName: sStr(rawOp.lastName, 80),
      name: sStr(rawOp.name || `${rawOp.firstName || ''} ${rawOp.lastName || ''}`, 160) || 'اپراتور',
      fatherName: sStr(rawOp.fatherName, 80),
      nationalId: sStr(rawOp.nationalId, 20),
      mobile: sStr(rawOp.mobile, 24),
      management: sStr(rawOp.management || 'مدیریت اتوماسیون و ارتباطات', 160),
      supervision: sStr(rawOp.supervision, 120),
      unit: sStr(rawOp.unit, 120),
      role: sStr(rawOp.role, 160),
    });

    const acts = Array.isArray(body.activities) ? body.activities.slice(0, 30) : [];
    const photoInserts: D1PreparedStatement[] = [];
    const photoUrls: string[] = [];

    cleanPhotos.forEach((dataUrl, idx) => {
      const pid = `${id}_ph_${idx}`;
      const mimeMatch = /^data:([^;]+);base64,/i.exec(dataUrl);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      photoInserts.push(
        db
          .prepare(
            `INSERT INTO graph_photos (id, graph_id, sort_order, mime_type, data_url, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(pid, id, idx, mimeType, dataUrl, dataUrl.length, now)
      );
      photoUrls.push(`/api/photos/${encodeURIComponent(pid)}`);
    });

    const graphInsert = db
      .prepare(
        `INSERT INTO graphs (
          id, timestamp, jalali_date, jalali_time, jalali_full,
          operator_json, asett, rebuildable, report_notes, activity_type,
          activities_json, conditional_fields_json, colleagues_json, location_json,
          duration_hours, duration_minutes, duration_seconds, duration_total_seconds,
          duration_formatted, duration_digital, duration_method,
          sync_status, synced_at, photo_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        Number(body.timestamp) || Date.now(),
        sStr(body.jalaliDate, 32),
        sStr(body.jalaliTime, 32),
        sStr(body.jalaliFull, 120),
        operatorJson,
        sStr(body.asett, 200),
        sStr(body.rebuildable, 200) || 'نامشخص',
        sStr(body.reportNotes, 3000),
        sStr(body.activityType, 500) || 'سایر موارد',
        JSON.stringify(acts),
        JSON.stringify(body.conditionalFields || {}),
        JSON.stringify(Array.isArray(body.colleagues) ? body.colleagues.slice(0, 20) : []),
        JSON.stringify(body.location || {}),
        sInt(body.durationHours, 0, 9999),
        sInt(body.durationMinutes, 0, 59),
        sInt(body.durationSeconds, 0, 59),
        sInt(body.durationTotalSeconds, 0),
        sStr(body.durationFormatted, 120),
        sStr(body.durationDigital, 32),
        sStr(body.durationMethod || 'دستی', 64),
        'synced',
        now,
        photoUrls.length,
        now,
        now
      );

    // استخراج درخواست‌های جایگزینی Rebuildable ID از فعالیت‌های مونتاژ و دمونتاژ
    const rawOpObj = JSON.parse(operatorJson) as Record<string, string>;
    const opServiceUnit = sStr(rawOp.serviceUnit || rawOpObj.unit || '', 150);
    const defaultWarehouseDesc = opServiceUnit ? `انبارک ${opServiceUnit}` : 'انبارک قسمت';

    // خواندن لیست انبارک‌های تعریف‌شده از ساختار سازمانی جهت تشخیص دقیق انبارک‌ها
    const orgRow = await db
      .prepare('SELECT units_json FROM org_structure WHERE id = ? LIMIT 1')
      .bind('default')
      .first<{ units_json: string }>();
    const orgUnits = safeParseJson<Array<{ name?: string; supervision?: string; warehouseAssetId?: string }>>(
      orgRow?.units_json,
      DEFAULT_UNITS
    );
    const warehouseUnitByCode = new Map<string, { name: string; supervision: string; warehouseAssetId: string }>();
    for (const u of orgUnits) {
      const whCode = String(u?.warehouseAssetId || '').trim();
      if (whCode) {
        warehouseUnitByCode.set(whCode.toUpperCase(), {
          name: String(u?.name || '').trim(),
          supervision: String(u?.supervision || '').trim(),
          warehouseAssetId: whCode,
        });
      }
    }
    const isWarehouseAssetCode = (assetCode: string) => {
      const up = String(assetCode || '').trim().toUpperCase();
      return Boolean(up && (warehouseUnitByCode.has(up) || up.startsWith('WH-')));
    };

    interface ReplReq {
      actionType: string;
      assetRecordId: string;
      asset: string;
      oldRebuildable: string;
      oldDescription: string;
      newAssetId: string;
      newRebuildable: string;
      transferredToWarehouse: boolean;
      warehouseAssetId: string;
      warehouseUnit: string;
      warehouseSupervision: string;
      newDescription: string;
    }

    const replList: ReplReq[] = [];
    const seenReplKeys = new Set<string>();
    const pushRepl = (item: Record<string, unknown>, fallbackAsset = '', fallbackOld = '', fallbackAction = '') => {
      const actionType = sStr(item.actionType || fallbackAction, 100);
      const isDisassembly = actionType.includes('دمونتاژ');
      const isAssembly = actionType.includes('مونتاژ') && !isDisassembly;
      const rawNewAsset = sStr(item.newAssetId, 200);
      const rawNewReb = sStr(item.newRebuildable, 200);
      let transferred = Boolean(item.transferredToWarehouse);
      let warehouseAssetId = sStr(item.warehouseAssetId, 200);

      if (!transferred && isDisassembly && ((rawNewAsset && isWarehouseAssetCode(rawNewAsset)) || (rawNewReb && isWarehouseAssetCode(rawNewReb)))) {
        transferred = true;
        warehouseAssetId = rawNewAsset || rawNewReb;
      }
      if (transferred && !warehouseAssetId) {
        const candidate = rawNewAsset || rawNewReb;
        if (candidate && candidate.toUpperCase() !== 'AU-0000' && candidate.toUpperCase() !== 'AU-00000') {
          warehouseAssetId = candidate;
        }
      }

      const targetAssetId = warehouseAssetId || rawNewAsset || (!['AU-0000', 'AU-00000', ''].includes(rawNewReb.toUpperCase()) ? rawNewReb : '');
      const rebCode = sStr(item.rebuildable || item.oldRebuildable || fallbackOld, 200);
      const assetName = sStr(item.asset || fallbackAsset, 200);
      const assetRecordId = sStr(item.assetRecordId, 128);

      if (!isDisassembly && !targetAssetId && !warehouseAssetId) return;
      if (isDisassembly && !rebCode && !assetName && !assetRecordId) return;

      const oldDesc = sStr(item.oldDescription || item.oldRebuildableDesc, 500);
      const whMeta = warehouseAssetId ? warehouseUnitByCode.get(warehouseAssetId.toUpperCase()) : undefined;
      const whUnit = sStr(item.warehouseUnit || whMeta?.name || '', 200);
      const whSup = sStr(item.warehouseSupervision || whMeta?.supervision || '', 200);
      const fieldNewReb = isDisassembly || transferred ? 'AU-0000' : '';
      const newDesc = transferred
        ? sStr(item.newDescription || item.warehouseDescription || (whUnit ? `انبارک ${whUnit}` : defaultWarehouseDesc), 500)
        : sStr(item.newDescription || item.newAssetDesc || item.newRebuildableDesc || '', 500);

      const key = `${actionType}|${assetRecordId}|${assetName.toLowerCase()}|${rebCode.toLowerCase()}|${targetAssetId.toLowerCase()}|${transferred ? '1' : '0'}`;
      if (seenReplKeys.has(key)) return;
      seenReplKeys.add(key);
      replList.push({
        actionType,
        assetRecordId,
        asset: assetName,
        oldRebuildable: rebCode,
        oldDescription: oldDesc,
        newAssetId: targetAssetId,
        newRebuildable: fieldNewReb,
        transferredToWarehouse: transferred,
        warehouseAssetId,
        warehouseUnit: whUnit,
        warehouseSupervision: whSup,
        newDescription: newDesc,
      });
    };

    if (Array.isArray(body.rebuildableReplacements)) {
      for (const item of body.rebuildableReplacements.slice(0, 30)) {
        if (item && typeof item === 'object') {
          pushRepl(item as Record<string, unknown>, sStr(body.asett, 200), sStr(body.rebuildable, 200), sStr(body.activityType, 100));
        }
      }
    } else {
      for (const act of acts) {
        if (act && typeof act === 'object') {
          const actObj = act as Record<string, unknown>;
          const cond = actObj.conditionalFields;
          if (cond && typeof cond === 'object') {
            pushRepl(
              cond as Record<string, unknown>,
              sStr(actObj.asett || body.asett, 200),
              sStr(actObj.rebuildable || body.rebuildable, 200),
              sStr(actObj.type || body.activityType, 100)
            );
          }
        }
      }
    }

    const assetUpdateStmts: D1PreparedStatement[] = [];
    const replacedAssets: Array<{
      id: string;
      asset: string;
      oldRebuildable: string;
      newRebuildable: string;
      newAssetId?: string;
      warehouseAssetId?: string;
      newDescription?: string;
    }> = [];

    for (const rep of replList) {
      let sourceRows: Array<{ id: string; asset: string; asset_short: string; rebuildable: string; description: string; supervision: string; unit: string }> = [];

      if (rep.assetRecordId && !rep.assetRecordId.startsWith('def_')) {
        const byId = await db
          .prepare('SELECT id, asset, asset_short, rebuildable, description, supervision, unit FROM assets WHERE id = ? LIMIT 1')
          .bind(rep.assetRecordId)
          .first<{ id: string; asset: string; asset_short: string; rebuildable: string; description: string; supervision: string; unit: string }>();
        if (byId) sourceRows = [byId];
      }

      if (sourceRows.length === 0 && rep.asset && rep.oldRebuildable) {
        const byAssetAndOld = await db
          .prepare(
            'SELECT id, asset, asset_short, rebuildable, description, supervision, unit FROM assets WHERE (TRIM(LOWER(asset)) = TRIM(LOWER(?)) OR TRIM(LOWER(asset_short)) = TRIM(LOWER(?))) AND TRIM(LOWER(rebuildable)) = TRIM(LOWER(?))'
          )
          .bind(rep.asset, rep.asset, rep.oldRebuildable)
          .all<{ id: string; asset: string; asset_short: string; rebuildable: string; description: string; supervision: string; unit: string }>();
        sourceRows = byAssetAndOld.results || [];
      }

      if (sourceRows.length === 0 && !rep.asset && rep.oldRebuildable) {
        const byOldOnly = await db
          .prepare(
            'SELECT id, asset, asset_short, rebuildable, description, supervision, unit FROM assets WHERE TRIM(LOWER(rebuildable)) = TRIM(LOWER(?)) LIMIT 1'
          )
          .bind(rep.oldRebuildable)
          .first<{ id: string; asset: string; asset_short: string; rebuildable: string; description: string; supervision: string; unit: string }>();
        if (byOldOnly) sourceRows = [byOldOnly];
      }

      const srcRow = sourceRows[0];
      const isDisassembly = rep.actionType.includes('دمونتاژ') || rep.transferredToWarehouse;
      const targetAsset = rep.warehouseAssetId || rep.newAssetId;
      const partCode = rep.oldRebuildable;
      const partDesc = rep.oldDescription || srcRow?.description || rep.newDescription || 'قطعه ثبت‌شده';
      const isRealPart = Boolean(partCode && !['AU-0000', 'AU-00000'].includes(partCode.toUpperCase()));
      const isTargetDifferent = Boolean(
        targetAsset &&
        targetAsset.toUpperCase() !== 'AU-0000' &&
        targetAsset.toUpperCase() !== 'AU-00000' &&
        targetAsset.trim().toLowerCase() !== (srcRow?.asset || rep.asset || '').trim().toLowerCase() &&
        targetAsset.trim().toLowerCase() !== (srcRow?.asset_short || '').trim().toLowerCase()
      );

      const isAssembly = rep.actionType.includes('مونتاژ') && !isDisassembly;
      const warehouseSrcId = sStr(rep.warehouseAssetId, 200);

      if (isAssembly && warehouseSrcId && partCode) {
        // ۱. کسر دقیق قطعه فقط از انبارک انتخاب‌شده (بدون حذف از سایر انبارک‌ها)
        if (rep.assetRecordId) {
          assetUpdateStmts.push(
            db
              .prepare(
                'DELETE FROM assets WHERE (TRIM(LOWER(asset)) = TRIM(LOWER(?)) OR TRIM(LOWER(asset_short)) = TRIM(LOWER(?))) AND TRIM(LOWER(rebuildable)) = TRIM(LOWER(?)) AND id != ?'
              )
              .bind(warehouseSrcId, warehouseSrcId, partCode, rep.assetRecordId)
          );
        } else {
          assetUpdateStmts.push(
            db
              .prepare(
                'DELETE FROM assets WHERE (TRIM(LOWER(asset)) = TRIM(LOWER(?)) OR TRIM(LOWER(asset_short)) = TRIM(LOWER(?))) AND TRIM(LOWER(rebuildable)) = TRIM(LOWER(?))'
              )
              .bind(warehouseSrcId, warehouseSrcId, partCode)
          );
        }

        // ۲. نصب قطعه روی اسلات خالی انتخاب‌شده (AU-0000) در ASSET ID تجهیز محل
        const targetEqAsset = sStr(rep.asset, 200);
        if (targetEqAsset) {
          const targetRowsRes = await db
            .prepare(
              'SELECT id, asset, asset_short, rebuildable, description, supervision, unit FROM assets WHERE TRIM(LOWER(asset)) = TRIM(LOWER(?)) OR TRIM(LOWER(asset_short)) = TRIM(LOWER(?))'
            )
            .bind(targetEqAsset, targetEqAsset)
            .all<{ id: string; asset: string; asset_short: string; rebuildable: string; description: string; supervision: string; unit: string }>();
          const targetList = targetRowsRes.results || [];
          const exactEmptySlot = rep.assetRecordId
            ? targetList.find(
                (r) =>
                  r.id === rep.assetRecordId &&
                  ['', 'au-0000', 'au-00000'].includes(r.rebuildable.trim().toLowerCase())
              )
            : undefined;
          const emptySlot =
            exactEmptySlot ||
            targetList.find((r) => ['', 'au-0000', 'au-00000'].includes(r.rebuildable.trim().toLowerCase()));

          if (emptySlot) {
            assetUpdateStmts.push(
              db
                .prepare("UPDATE assets SET rebuildable = ?, description = COALESCE(NULLIF(description, ''), ?) WHERE id = ?")
                .bind(partCode, partDesc, emptySlot.id)
            );
            replacedAssets.push({
              id: emptySlot.id,
              asset: emptySlot.asset,
              oldRebuildable: emptySlot.rebuildable,
              newRebuildable: partCode,
              newAssetId: emptySlot.asset,
              warehouseAssetId: warehouseSrcId,
              newDescription: partDesc,
            });
          } else {
            const tpl = targetList[0];
            const newAsmId = `asm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            assetUpdateStmts.push(
              db
                .prepare(
                  'INSERT OR IGNORE INTO assets (id, asset, asset_short, rebuildable, description, supervision, unit, imported_from_excel, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
                )
                .bind(
                  newAsmId,
                  tpl?.asset || targetEqAsset,
                  tpl?.asset_short || targetEqAsset,
                  partCode,
                  tpl?.description || partDesc,
                  tpl?.supervision || '',
                  tpl?.unit || '',
                  now
                )
            );
            replacedAssets.push({
              id: newAsmId,
              asset: tpl?.asset || targetEqAsset,
              oldRebuildable: 'AU-0000',
              newRebuildable: partCode,
              newAssetId: tpl?.asset || targetEqAsset,
              warehouseAssetId: warehouseSrcId,
              newDescription: tpl?.description || partDesc,
            });
          }
        }
        continue;
      }

      // ۱. به‌روزرسانی/حذف ردیف مبدا: در دمونتاژ یا انتقال به Asset جدید، محل قبلی خالی (AU-0000) یا از انبارک حذف می‌شود
      if (isDisassembly) {
        for (const row of sourceRows) {
          assetUpdateStmts.push(db.prepare("UPDATE assets SET rebuildable = 'AU-0000' WHERE id = ?").bind(row.id));
          replacedAssets.push({
            id: row.id,
            asset: row.asset,
            oldRebuildable: row.rebuildable,
            newRebuildable: 'AU-0000',
            newAssetId: targetAsset || undefined,
            warehouseAssetId: rep.warehouseAssetId || undefined,
          });
        }
      } else if (isTargetDifferent) {
        for (const row of sourceRows) {
          if (isWarehouseAssetCode(row.asset)) {
            assetUpdateStmts.push(db.prepare('DELETE FROM assets WHERE id = ?').bind(row.id));
          } else {
            assetUpdateStmts.push(db.prepare("UPDATE assets SET rebuildable = 'AU-0000' WHERE id = ?").bind(row.id));
          }
          replacedAssets.push({
            id: row.id,
            asset: row.asset,
            oldRebuildable: row.rebuildable,
            newRebuildable: isWarehouseAssetCode(row.asset) ? '' : 'AU-0000',
            newAssetId: targetAsset,
          });
        }
      }

      // ۲. ثبت قطعه (Rebuildable ثابت) روی ASSET ID مقصد یا انبارک بخش
      if (targetAsset && isRealPart && (isDisassembly || isTargetDifferent)) {
        const partSup = rep.warehouseSupervision || srcRow?.supervision || '';
        const partUnit = rep.warehouseUnit || srcRow?.unit || '';

        const existingTargetRows = await db
          .prepare('SELECT id, asset, asset_short, rebuildable, description, supervision, unit FROM assets WHERE TRIM(LOWER(asset)) = TRIM(LOWER(?)) OR TRIM(LOWER(asset_short)) = TRIM(LOWER(?))')
          .bind(targetAsset, targetAsset)
          .all<{ id: string; asset: string; asset_short: string; rebuildable: string; description: string; supervision: string; unit: string }>();
        const targetList = existingTargetRows.results || [];
        const existingSame = targetList.find((r) => r.rebuildable.trim().toLowerCase() === partCode.trim().toLowerCase());

        if (existingSame) {
          if (!existingSame.description && partDesc) {
            assetUpdateStmts.push(db.prepare('UPDATE assets SET description = ? WHERE id = ?').bind(partDesc, existingSame.id));
          }
        } else {
          const emptyTargetSlot = targetList.find((r) => ['', 'au-0000', 'au-00000'].includes(r.rebuildable.trim().toLowerCase()));
          if (emptyTargetSlot) {
            assetUpdateStmts.push(
              db
                .prepare("UPDATE assets SET rebuildable = ?, description = COALESCE(NULLIF(description, ''), ?), supervision = COALESCE(NULLIF(supervision, ''), ?), unit = COALESCE(NULLIF(unit, ''), ?) WHERE id = ?")
                .bind(partCode, partDesc, partSup, partUnit, emptyTargetSlot.id)
            );
          } else {
            const templateRow = targetList[0];
            const destFullAsset = templateRow?.asset || targetAsset;
            const destShortAsset = templateRow?.asset_short || targetAsset;
            const destDesc = templateRow?.description || partDesc;
            const destSup = templateRow?.supervision || partSup;
            const destUnit = templateRow?.unit || partUnit;
            const safeSlug = `${destFullAsset}_${partCode}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
            const newDestId = `${rep.transferredToWarehouse ? 'wh' : 'mv'}_${safeSlug}_${Date.now().toString(36)}`;
            assetUpdateStmts.push(
              db
                .prepare(
                  'INSERT OR IGNORE INTO assets (id, asset, asset_short, rebuildable, description, supervision, unit, imported_from_excel, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
                )
                .bind(newDestId, destFullAsset, destShortAsset, partCode, destDesc, destSup, destUnit, now)
            );
          }
        }
      }

      // ۳. در صورت مونتاژ قطعه روی تجهیز محل (غیرانبارکی)، حذف نسخه تکراری همان قطعه از انبارک‌ها
      if (!isDisassembly && isRealPart && targetAsset && !isWarehouseAssetCode(targetAsset)) {
        const whHoldingRows = await db
          .prepare('SELECT id, asset FROM assets WHERE TRIM(LOWER(rebuildable)) = TRIM(LOWER(?))')
          .bind(partCode)
          .all<{ id: string; asset: string }>();
        for (const whRow of whHoldingRows.results || []) {
          if (
            isWarehouseAssetCode(whRow.asset) &&
            whRow.asset.trim().toLowerCase() !== targetAsset.trim().toLowerCase()
          ) {
            assetUpdateStmts.push(db.prepare('DELETE FROM assets WHERE id = ?').bind(whRow.id));
          }
        }
      }
    }

    await db.batch([graphInsert, ...photoInserts, ...assetUpdateStmts]);
    return json({ ok: true, id, syncedAt: now, photos: photoUrls, replacedAssets });
  }

  if (path.startsWith('/api/graphs/') && method === 'PUT') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!admin) return json({ ok: false, error: 'نیاز به ورود مدیر دارید' }, 401);
    const id = decodeURIComponent(path.slice('/api/graphs/'.length)).trim();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const now = new Date().toISOString();
    await db
      .prepare(`UPDATE graphs SET report_notes = COALESCE(?, report_notes), sync_status = ?, synced_at = ?, updated_at = ? WHERE id = ?`)
      .bind(body.reportNotes !== undefined ? sStr(body.reportNotes, 3000) : null, 'synced', now, now, id)
      .run();
    return json({ ok: true, id, syncedAt: now });
  }

  if (path.startsWith('/api/graphs/') && method === 'DELETE') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!admin) return json({ ok: false, error: 'نیاز به ورود مدیر دارید' }, 401);
    const id = decodeURIComponent(path.slice('/api/graphs/'.length)).trim();
    await db.batch([
      db.prepare(`DELETE FROM graph_photos WHERE graph_id = ?`).bind(id),
      db.prepare(`DELETE FROM graphs WHERE id = ?`).bind(id),
    ]);
    return json({ ok: true });
  }

  // 7. Organization Structure
  if (path === '/api/org-structure' && method === 'GET') {
    const row = await db.prepare(`SELECT * FROM org_structure WHERE id = 'main'`).first();
    return json({
      ok: true,
      version: String(row?.version || ORG_STRUCTURE_VERSION),
      supervisions: safeParseJson<string[]>(row?.supervisions_json, [...DEFAULT_SUPERVISIONS]),
      units: safeParseJson<Array<{ name?: string; supervision?: string; warehouseAssetId?: string }>>(
        row?.units_json,
        [...DEFAULT_UNITS]
      )
        .map((u) => ({
          name: sStr(u?.name, 150),
          supervision: sStr(u?.supervision, 150),
          warehouseAssetId: sStr(u?.warehouseAssetId, 150),
        }))
        .filter((u) => u.name.length > 0),
    });
  }

  if (path === '/api/org-structure' && method === 'PUT') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(admin, 'orgManage') && !hasAdminModule(admin, 'adminManage')) {
      return json({ ok: false, error: 'عدم دسترسی به مدیریت ساختار سازمانی' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as {
      version?: string;
      supervisions?: string[];
      units?: Array<{ name?: string; supervision?: string; warehouseAssetId?: string }>;
    };
    const supervisions = (Array.isArray(body.supervisions) ? body.supervisions : [])
      .map((s) => sStr(s, 150))
      .filter(Boolean)
      .slice(0, 200);
    const units = (Array.isArray(body.units) ? body.units : [])
      .map((u) => ({
        name: sStr(u?.name, 150),
        supervision: sStr(u?.supervision, 150),
        warehouseAssetId: sStr(u?.warehouseAssetId, 150),
      }))
      .filter((u) => u.name.length > 0)
      .slice(0, 500);
    const now = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO org_structure (id, version, supervisions_json, units_json, updated_at)
         VALUES ('main', ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           version = excluded.version,
           supervisions_json = excluded.supervisions_json,
           units_json = excluded.units_json,
           updated_at = excluded.updated_at`
      )
      .bind(sStr(body.version || ORG_STRUCTURE_VERSION, 80), JSON.stringify(supervisions), JSON.stringify(units), now)
      .run();

    return json({ ok: true, supervisions, units });
  }

  // 8. Assets & Rebuildables Catalog
  if (path === '/api/assets' && method === 'GET') {
    const res = await db.prepare(`SELECT * FROM assets ORDER BY created_at ASC`).all();
    return json({
      ok: true,
      items: res.results.map((r) => ({
        id: String(r.id),
        asset: String(r.asset || ''),
        assetShort: String(r.asset_short || ''),
        rebuildable: String(r.rebuildable || ''),
        description: String(r.description || ''),
        supervision: String(r.supervision || ''),
        unit: String(r.unit || ''),
        importedFromExcel: Number(r.imported_from_excel) === 1,
        createdAt: String(r.created_at || ''),
      })),
    });
  }

  if (path === '/api/assets' && method === 'POST') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(admin, 'assetRebuildable')) {
      return json({ ok: false, error: 'عدم دسترسی به ماژول asset &Rebuildable' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as {
      items?: Array<Record<string, unknown>>;
      record?: Record<string, unknown>;
    };
    const rawList = Array.isArray(body.items) ? body.items : body.record ? [body.record] : [];
    if (rawList.length === 0) return json({ ok: false, error: 'رکوردی ارسال نشده است' }, 400);

    const now = new Date().toISOString();
    const savedIds: string[] = [];
    const stmts = rawList.map((r) => {
      const id = sStr(r.id, 128) || makeId('asset');
      savedIds.push(id);
      return db
        .prepare(
          `INSERT INTO assets (id, asset, asset_short, rebuildable, description, supervision, unit, imported_from_excel, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             asset = excluded.asset,
             asset_short = excluded.asset_short,
             rebuildable = excluded.rebuildable,
             description = excluded.description,
             supervision = excluded.supervision,
             unit = excluded.unit,
             imported_from_excel = excluded.imported_from_excel`
        )
        .bind(
          id,
          sStr(r.asset || 'تجهیز نامشخص', 200),
          sStr(r.assetShort, 200),
          sStr(r.rebuildable || 'قطعه نامشخص', 200),
          sStr(r.description, 500),
          sStr(r.supervision, 150),
          sStr(r.unit, 150),
          r.importedFromExcel ? 1 : 0,
          sStr(r.createdAt || now, 64)
        );
    });

    for (let i = 0; i < stmts.length; i += 50) {
      await db.batch(stmts.slice(i, i + 50));
    }
    await db.prepare(`INSERT OR IGNORE INTO system_config (key, value) VALUES ('assets_seeded', '1')`).run();
    return json({ ok: true, id: savedIds[0], count: savedIds.length });
  }

  if (path.startsWith('/api/assets/') && method === 'DELETE') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(admin, 'assetRebuildable')) {
      return json({ ok: false, error: 'عدم دسترسی به حذف قطعه' }, 403);
    }
    const id = decodeURIComponent(path.slice('/api/assets/'.length)).trim();
    await db.prepare(`DELETE FROM assets WHERE id = ?`).bind(id).run();
    return json({ ok: true });
  }

  // 9. Admins Registry
  if (path === '/api/admins' && method === 'GET') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(admin, 'adminManage')) {
      return json({ ok: false, error: 'عدم دسترسی به فهرست مدیران' }, 403);
    }
    const res = await db.prepare(`SELECT * FROM admins ORDER BY created_at ASC`).all();
    return json({ ok: true, admins: res.results.map(mapAdminRow) });
  }

  if (path === '/api/admins' && method === 'POST') {
    const actor = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(actor, 'adminManage')) {
      return json({ ok: false, error: 'عدم دسترسی به مدیریت مدیران' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const username = sStr(body.username, 64).toLowerCase().replace(/[^a-z0-9_\-]/g, '_');
    if (!username) return json({ ok: false, error: 'نام کاربری معتبر نیست' }, 400);

    const existing = await db.prepare(`SELECT * FROM admins WHERE username = ?`).bind(username).first();
    const rawPassword = typeof body.password === 'string' ? body.password.trim() : '';

    if (!existing && !rawPassword) {
      return json({ ok: false, error: 'تعیین کلمه عبور برای مدیر جدید الزامی است' }, 400);
    }

    const permsIn = (body.permissions || {}) as Partial<AdminPermissions>;
    const perms: AdminPermissions = {
      orgManage: Boolean(permsIn.orgManage),
      adminManage: Boolean(permsIn.adminManage),
      backup: Boolean(permsIn.backup),
      personnelManage: Boolean(permsIn.personnelManage),
      assetRebuildable: permsIn.assetRebuildable !== false,
    };

    const passwordHash = rawPassword
      ? await hashPassword(rawPassword)
      : String(existing?.password_hash || '');
    const now = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO admins (username, full_name, password_hash, supervision, unit, is_super_admin, permissions_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(username) DO UPDATE SET
           full_name = excluded.full_name,
           password_hash = excluded.password_hash,
           supervision = excluded.supervision,
           unit = excluded.unit,
           permissions_json = excluded.permissions_json,
           updated_at = excluded.updated_at`
      )
      .bind(
        username,
        sStr(body.fullName || username, 160),
        passwordHash,
        sStr(body.supervision || 'همه سرپرستی‌ها', 120),
        sStr(body.unit || 'همه واحدها', 120),
        body.isSuperAdmin ? 1 : 0,
        JSON.stringify(perms),
        now,
        now
      )
      .run();

    return json({ ok: true, username });
  }

  if (path.startsWith('/api/admins/') && method === 'DELETE') {
    const actor = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(actor, 'adminManage')) {
      return json({ ok: false, error: 'عدم دسترسی به حذف مدیر' }, 403);
    }
    const target = decodeURIComponent(path.slice('/api/admins/'.length)).trim().toLowerCase();
    if (target === 'admin' || target === '417734' || target === '417737') {
      return json({ ok: false, error: 'امکان حذف مدیران ارشد سیستم وجود ندارد' }, 400);
    }
    await db.prepare(`DELETE FROM admins WHERE username = ?`).bind(target).run();
    return json({ ok: true });
  }

  // 10. Personnel Overrides
  if (path === '/api/personnel-overrides' && method === 'GET') {
    const admin = await getAuthenticatedAdmin(request, db);
    const canFull = hasAdminModule(admin, 'personnelManage');
    const res = await db.prepare(`SELECT * FROM personnel_overrides ORDER BY updated_at DESC`).all();
    return json({
      ok: true,
      overrides: res.results.map((r) => ({
        code: String(r.code),
        action: String(r.action),
        name: String(r.name),
        nationalId: canFull ? String(r.national_id || '') : '',
        mobile: canFull ? String(r.mobile || '') : '',
        management: String(r.management || 'مدیریت اتوماسیون و ارتباطات'),
        supervision: String(r.supervision || ''),
        serviceUnit: String(r.service_unit || ''),
        jobTitle: String(r.job_title || ''),
      })),
    });
  }

  if (path === '/api/personnel-overrides' && method === 'POST') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(admin, 'personnelManage')) {
      return json({ ok: false, error: 'عدم دسترسی به مدیریت بانک پرسنل' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as {
      record?: Record<string, unknown>;
      action?: string;
    };
    const rec = body.record || {};
    const code = toEnglishDigits(sStr(rec.code, 32)).replace(/\D/g, '');
    if (!code) return json({ ok: false, error: 'شماره پرسنلی معتبر نیست' }, 400);
    const action = body.action === 'delete' ? 'delete' : 'upsert';
    const now = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO personnel_overrides (code, action, name, national_id, mobile, management, supervision, service_unit, job_title, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           action = excluded.action,
           name = excluded.name,
           national_id = excluded.national_id,
           mobile = excluded.mobile,
           management = excluded.management,
           supervision = excluded.supervision,
           service_unit = excluded.service_unit,
           job_title = excluded.job_title,
           updated_at = excluded.updated_at`
      )
      .bind(
        code,
        action,
        sStr(rec.name || code, 160),
        toEnglishDigits(sStr(rec.nationalId, 20)).replace(/\D/g, ''),
        toEnglishDigits(sStr(rec.mobile, 24)),
        sStr(rec.management || 'مدیریت اتوماسیون و ارتباطات', 160),
        sStr(rec.supervision, 120),
        sStr(rec.serviceUnit, 120),
        sStr(rec.jobTitle, 160),
        now
      )
      .run();

    return json({ ok: true, code, action });
  }

  if (path === '/api/personnel-overrides' && method === 'DELETE') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(admin, 'personnelManage')) {
      return json({ ok: false, error: 'عدم دسترسی به بازنشانی بانک پرسنل' }, 403);
    }
    await db.prepare(`DELETE FROM personnel_overrides`).run();
    return json({ ok: true });
  }

  // 11. Full Backup & Restore (with embedded base64 photos from D1)
  if (path === '/api/backup' && method === 'GET') {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!hasAdminModule(admin, 'backup')) {
      return json({ ok: false, error: 'عدم دسترسی به پشتیبان‌گیری' }, 403);
    }
    const graphs = await readGraphsWithPhotoUrls(db, true);
    const adminRes = await db.prepare(`SELECT * FROM admins`).all();
    const orgRow = await db.prepare(`SELECT * FROM org_structure WHERE id = 'main'`).first();
    const assetRes = await db.prepare(`SELECT * FROM assets ORDER BY created_at ASC`).all();
    const pRes = await db.prepare(`SELECT * FROM personnel_overrides`).all();

    return json({
      ok: true,
      exportedAt: new Date().toISOString(),
      version: APP_VERSION,
      data: {
        graphs,
        admins: adminRes.results.map(mapAdminRow),
        orgStructure: {
          version: String(orgRow?.version || ORG_STRUCTURE_VERSION),
          supervisions: safeParseJson<string[]>(orgRow?.supervisions_json, [...DEFAULT_SUPERVISIONS]),
          units: safeParseJson<Array<{ name?: string; supervision?: string; warehouseAssetId?: string }>>(
            orgRow?.units_json,
            [...DEFAULT_UNITS]
          )
            .map((u) => ({
              name: sStr(u?.name, 150),
              supervision: sStr(u?.supervision, 150),
              warehouseAssetId: sStr(u?.warehouseAssetId, 150),
            }))
            .filter((u) => u.name.length > 0),
        },
        assetRebuildables: assetRes.results.map((r) => ({
          id: String(r.id),
          asset: String(r.asset || ''),
          assetShort: String(r.asset_short || ''),
          rebuildable: String(r.rebuildable || ''),
          description: String(r.description || ''),
          supervision: String(r.supervision || ''),
          unit: String(r.unit || ''),
          importedFromExcel: Number(r.imported_from_excel) === 1,
          createdAt: String(r.created_at || ''),
        })),
        personnelOverrides: pRes.results.map((r) => ({
          code: String(r.code),
          action: String(r.action),
          name: String(r.name),
          nationalId: String(r.national_id || ''),
          mobile: String(r.mobile || ''),
          management: String(r.management || ''),
          supervision: String(r.supervision || ''),
          serviceUnit: String(r.service_unit || ''),
          jobTitle: String(r.job_title || ''),
        })),
      },
    });
  }

  return json({ ok: false, error: 'مسیر API یافت نشد' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        console.error('Worker API error:', err);
        const msg = err instanceof Error ? err.message : String(err);
        return json({ ok: false, error: msg }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
