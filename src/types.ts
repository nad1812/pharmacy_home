export type StockState = 'new' | 'plenty' | 'normal' | 'low' | 'empty';
export type PersonType = 'adult' | 'child';

export const STOCK_STATES: { key: StockState; label: string; color: string }[] = [
  { key: 'new', label: 'Новое', color: '#2563eb' },
  { key: 'plenty', label: 'Много', color: '#16a34a' },
  { key: 'normal', label: 'Нормально', color: '#16a34a' },
  { key: 'low', label: 'Мало', color: '#d97706' },
  { key: 'empty', label: 'Закончилось', color: '#dc2626' },
];

export function stockMeta(state: StockState) {
  return STOCK_STATES.find((x) => x.key === state) ?? STOCK_STATES[0];
}

export type Person = {
  id: string;
  family_id: string;
  name: string;
  type: PersonType;
  account_role: string | null;
};

// Для кого препарат — свойство самого лекарства, не человека.
export type MedicineAudience = 'adult' | 'child' | 'both';

export const AUDIENCE_OPTIONS: { key: MedicineAudience; label: string }[] = [
  { key: 'adult', label: 'взрослый' },
  { key: 'child', label: 'детское' },
  { key: 'both', label: 'оба' },
];

export function audienceLabel(a: MedicineAudience | null | undefined): string | null {
  if (!a) return null;
  return AUDIENCE_OPTIONS.find((x) => x.key === a)?.label ?? null;
}

// Раздел средства: лекарство / гигиена и уход / витамины. Свойство средства.
export type MedicineSection = 'medicine' | 'care' | 'vitamin';

export const SECTION_OPTIONS: { key: MedicineSection; label: string }[] = [
  { key: 'medicine', label: 'Лекарства' },
  { key: 'care', label: 'Гигиена и уход' },
  { key: 'vitamin', label: 'Витамины' },
];

export function sectionLabel(x: MedicineSection | null | undefined): string {
  return SECTION_OPTIONS.find((o) => o.key === x)?.label ?? 'Лекарства';
}

// Тип запаса — свойство упаковки: держим и пополняем / остаток от лечения.
export type PackageKind = 'maintained' | 'leftover';

export const KIND_OPTIONS: { key: PackageKind; label: string }[] = [
  { key: 'maintained', label: 'Постоянный запас' },
  { key: 'leftover', label: 'Остаток от лечения' },
];

export function kindLabel(x: PackageKind | null | undefined): string {
  return KIND_OPTIONS.find((o) => o.key === x)?.label ?? 'Постоянный запас';
}

// Категория/группа средства (справочник): противовирусные, от кашля …
export type MedicineCategory = { id: string; name: string; sort_order?: number };

// Набор стандартных категорий (для кнопки «добавить стандартные»).
export const DEFAULT_CATEGORIES: string[] = [
  'противовирусные', 'жаропонижающие', 'от кашля', 'от насморка', 'для горла',
  'иммунитет/витамины', 'антисептики', 'от аллергии', 'обезболивающие', 'ЖКТ',
];

export type Medicine = {
  id: string;
  name: string;
  dosage: string | null;
  form: string | null;
  manufacturer: string | null;
  audience: MedicineAudience | null;
  equivalent_group_id: string | null;
  section?: MedicineSection | null;
  category_id?: string | null; // устарело с v0.8
  category?: { id: string; name: string } | null; // устарело с v0.8
  categories?: { id: string; name: string }[];
  active_ingredient?: string | null;
  purpose?: string | null;
  usage_rules?: string | null;
  description?: string | null;
};

// Форма — справочник (можно ввести свою).
export const FORM_OPTIONS: string[] = [
  'таблетки', 'капсулы', 'флакон', 'капли', 'спрей', 'сироп', 'мазь', 'свечи', 'порошок',
];

// Единица количества по форме (таблетки → шт, флакон → мл …).
export function unitForForm(form: string | null | undefined): string {
  const f = (form || '').toLowerCase().trim();
  if (['таблетки', 'капсулы', 'свечи'].includes(f)) return 'шт';
  if (['флакон', 'капли', 'спрей', 'сироп'].includes(f)) return 'мл';
  if (f === 'мазь') return 'г';
  if (f === 'порошок') return 'пакет';
  return '';
}

// Замена: полный аналог (то же вещество) / частичный (та же задача).
export type ReplacementKind = 'full' | 'partial';

export const REPLACEMENT_OPTIONS: { key: ReplacementKind; label: string }[] = [
  { key: 'full', label: 'полный аналог' },
  { key: 'partial', label: 'частичный' },
];

// Вход для создания средства + упаковки из карточки «Завести».
export type NewMedicine = {
  // средство
  name: string;
  section: MedicineSection;
  categoryIds: string[];
  audience: MedicineAudience | null;
  form?: string | null;
  activeIngredient?: string | null;
  dosage?: string | null;
  purpose?: string | null;
  usageRules?: string | null;
  description?: string | null;
  replacement?: { medicineId: string; kind: ReplacementKind } | null;
  // упаковка
  kind: PackageKind;
  stock: StockState;
  quantity?: string | null;
  quantityUnit?: string | null;
  storagePlaceId: string | null;
  expiry?: string | null;
  openLifeMonths?: number | null;
  openedAt?: string | null;
  checkExpiry?: boolean;
  checkAfterOpen?: boolean;
  checkQuantity?: boolean;
  // покупка (необязательно)
  price?: string | null;
  purchasedAt?: string | null;
};

// Наличие для отображения в схемах: есть / мало / нет.
export type Avail = 'yes' | 'low' | 'no';

export function availFromStock(state: StockState | null | undefined): Avail {
  if (state === 'new' || state === 'plenty' || state === 'normal') return 'yes';
  if (state === 'low') return 'low';
  return 'no';
}

export function availRank(a: Avail): number {
  return a === 'yes' ? 2 : a === 'low' ? 1 : 0;
}

export const AVAIL_META: Record<Avail, { label: string; color: string; bg: string; border: string }> = {
  yes: { label: 'есть', color: '#166534', bg: '#f0fdf4', border: '#bbf7d0' },
  low: { label: 'мало', color: '#9a3412', bg: '#fff7ed', border: '#fed7aa' },
  no: { label: 'нет', color: '#991b1b', bg: '#fef2f2', border: '#fecaca' },
};

export type StoragePlace = { id: string; name: string };

export type OriginPrescription = { id: string; date: string | null; diagnosis: string | null };

export type PackageRow = {
  id: string;
  medicine_id: string;
  stock_state: StockState;
  expiry_date: string | null;
  storage_place_id: string | null;
  last_checked_at: string | null;
  kind: PackageKind;
  origin_prescription_id: string | null;
  quantity?: number | null;
  quantity_unit?: string | null;
  opened_at?: string | null;
  open_life_months?: number | null;
  expiry_warn_months?: number | null;
  check_expiry?: boolean;
  check_after_open?: boolean;
  check_quantity?: boolean;
  medicine: Medicine | null;
  storage_place: StoragePlace | null;
  origin_prescription?: OriginPrescription | null;
};

export type Symptom = { id: string; name: string };
export type EquivalentGroup = { id: string; name: string };
export type Scheme = { id: string; person_id: string; name: string };

export type EpisodeStatus = 'active' | 'finished';

export type Episode = {
  id: string;
  person_id: string;
  started_at: string;
  ended_at: string | null;
  status: EpisodeStatus;
  diagnosis: string | null;
  person: { name: string } | null;
};

export type EpisodeSymptom = {
  id: string;
  symptom_id: string;
  appeared_at: string | null;
  disappeared_at: string | null;
  current_state_id: string | null;
  symptom: { id: string; name: string } | null;
};

export type FamilyOverview = {
  medicines: number;
  lowOrEmpty: number;
  toBuy: number;
  schemes: number;
  activeEpisodes: number;
};

export type SchemeItemStatus = 'usual' | 'as_needed' | 'from_history';

export const SCHEME_ITEM_STATUSES: { key: SchemeItemStatus; label: string }[] = [
  { key: 'usual', label: 'обычно' },
  { key: 'as_needed', label: 'по необходимости' },
  { key: 'from_history', label: 'из истории' },
];

export function schemeStatusLabel(s: SchemeItemStatus) {
  return SCHEME_ITEM_STATUSES.find((x) => x.key === s)?.label ?? s;
}

export type SchemeItemKind = 'medicine' | 'group' | 'action';

export type SchemeItem = {
  id: string;
  scheme_id: string;
  medicine_id: string | null;
  equivalent_group_id: string | null;
  free_text: string | null;
  status: SchemeItemStatus;
  note: string | null;
  medicine: { name: string } | null;
  equivalent_group: { name: string } | null;
};

export function schemeItemLabel(it: SchemeItem): string {
  if (it.medicine) return it.medicine.name;
  if (it.equivalent_group) return it.equivalent_group.name;
  return it.free_text ?? '—';
}
