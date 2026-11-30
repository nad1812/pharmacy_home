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

// «Для кого» (v0.12): область — все/взрослые/дети — или конкретные люди (personal).
export type AudienceScope = 'all' | 'adults' | 'children' | 'personal';
export const AUDIENCE_SCOPE_OPTIONS: { key: 'all' | 'adults' | 'children'; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'adults', label: 'Только взрослые' },
  { key: 'children', label: 'Только дети' },
];
export function audienceScopeLabel(scope: string | null | undefined, persons?: { name: string }[]): string {
  if (scope === 'personal') return persons && persons.length ? persons.map((p) => p.name).join(', ') : 'лично';
  if (scope === 'adults') return 'только взрослые';
  if (scope === 'children') return 'только дети';
  return 'все';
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
  primary_category_id?: string | null; // главная категория (группа в списке)
  active_ingredient?: string | null;
  purpose?: string | null;
  usage_rules?: string | null;
  description?: string | null;      // что это и зачем (справочник)
  notes?: string | null;            // мои заметки: как переносится, реакция детей, помогает ли
  // Правила проверок/докупки (v0.11) — на средстве, одинаковы для всех упаковок.
  keep_stock?: boolean | null;          // держать постоянный запас
  stock_target?: number | null;         // сколько держать (1 в ходу + запас)
  check_expiry?: boolean | null;        // проверять срок годности
  expiry_warn_months?: number | null;   // за сколько мес предупредить
  check_after_open?: boolean | null;    // проверять после вскрытия
  open_life_days?: number | null;       // годен после вскрытия, дней
  check_usage?: boolean | null;         // проверять остаток «по пользованию»
  usage_check_days?: number | null;     // интервал проверки остатка, дней
  // v0.12 «для кого» + v0.13
  audience_scope?: string | null;       // all / adults / children / personal
  persons?: { id: string; name: string }[]; // кто пользуется (для personal)
  kind?: PackageKind | null;            // тип запаса средства (постоянный/остаток)
  pack_qty?: number | null;             // форма выпуска: количество
  pack_unit?: string | null;            // форма выпуска: единица
  scheme_linked?: boolean | null;       // важно при болезни (по схеме)
  illness_check_days?: number | null;   // интервал сверки при инциденте
  entered_by?: string | null;           // кто завёл средство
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
  next_check_at?: string | null; // следующая проверка остатка «по пользованию» (v0.11)
  dosage?: string | null;        // дозировка этой упаковки (v0.13)
  purchased_by?: string | null;  // кто купил (v0.13)
  entered_by?: string | null;    // кто внёс (v0.13)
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

export type SymptomKind = 'value' | 'state';

export const SYMPTOM_KIND_OPTIONS: { key: SymptomKind; label: string; hint: string }[] = [
  { key: 'state', label: 'Состояние', hint: 'выбор из списка: нос — заложенность, зелёные…' },
  { key: 'value', label: 'Значение', hint: 'число: температура 38,5' },
];

export function symptomKindLabel(k: SymptomKind | null | undefined): string {
  return k === 'value' ? 'значение' : 'состояние';
}

// Симптом справочника семьи. kind: value — число (температура); state — из списка состояний.
export type Symptom = { id: string; name: string; kind?: SymptomKind };

// Опции области «для кого» у схемы (как у лекарств). personal = конкретные люди.
export const SCHEME_SCOPE_OPTIONS: { key: 'all' | 'adults' | 'children' | 'personal'; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'adults', label: 'Взрослые' },
  { key: 'children', label: 'Дети' },
  { key: 'personal', label: 'Конкретные' },
];

// Состояние симптома: для state — просто название; для value (температура) —
// именованный диапазон с границами min/max.
export type SymptomState = {
  id: string;
  symptom_id: string;
  name: string;
  sort_order: number;
  min_value?: number | null;
  max_value?: number | null;
};

// Подпись диапазона для показа: «36–37», «ниже 36», «от 39.5».
export function bandRangeLabel(min?: number | null, max?: number | null): string {
  if (min == null && max == null) return '';
  if (min == null) return `ниже ${max}`;
  if (max == null) return `от ${min}`;
  return `${min}–${max}`;
}

// Какому диапазону принадлежит число (нижняя граница включительно, верхняя — нет).
export function classifyBand(states: SymptomState[], value: number): SymptomState | null {
  for (const st of states) {
    if (st.min_value == null && st.max_value == null) continue;
    const okMin = st.min_value == null || value >= st.min_value;
    const okMax = st.max_value == null || value < st.max_value;
    if (okMin && okMax) return st;
  }
  return null;
}

// Базовое состояние/диапазон для автонабора.
export type BaseState = { name: string; min?: number; max?: number };

// Базовый набор симптомов/состояний (для кнопки «Завести базовые»).
export const BASE_SYMPTOMS: { name: string; kind: SymptomKind; states?: BaseState[]; cats?: string[] }[] = [
  { name: 'Температура', kind: 'value', cats: ['жаропонижающие'], states: [
    { name: 'пониженная', max: 36.0 },
    { name: 'норма', min: 36.0, max: 37.1 },
    { name: 'чуть повышенная', min: 37.1, max: 37.8 },
    { name: 'высокая', min: 37.8, max: 38.5 },
    { name: 'очень высокая', min: 38.5, max: 39.5 },
    { name: 'критическая', min: 39.5 },
  ] },
  { name: 'Нос', kind: 'state', cats: ['от насморка'], states: [{ name: 'заложенность' }, { name: 'прозрачные' }, { name: 'густые' }, { name: 'зелёные' }] },
  { name: 'Горло', kind: 'state', cats: ['для горла'], states: [{ name: 'красное' }, { name: 'болит' }, { name: 'налёт' }] },
  { name: 'Кашель', kind: 'state', cats: ['от кашля'], states: [{ name: 'першение' }, { name: 'сухой' }, { name: 'влажный' }, { name: 'приступами' }] },
  { name: 'Ухо', kind: 'state', states: [{ name: 'болит' }, { name: 'стреляет' }, { name: 'выделения' }] },
  { name: 'Глаз', kind: 'state', states: [{ name: 'покраснение' }, { name: 'гной/закисает' }, { name: 'слезится' }, { name: 'зуд' }] },
  { name: 'Живот', kind: 'state', cats: ['ЖКТ'], states: [{ name: 'болит' }, { name: 'тошнота' }, { name: 'понос' }, { name: 'рвота' }] },
  { name: 'Сыпь', kind: 'state', cats: ['от аллергии'], states: [{ name: 'есть' }] },
  { name: 'Самочувствие', kind: 'state', states: [{ name: 'слабость' }, { name: 'озноб' }, { name: 'головная боль' }] },
];

export type EquivalentGroup = { id: string; name: string };
export type Scheme = {
  id: string;
  person_id: string | null;
  name: string;
  audience_scope?: string | null;            // all | adults | children | personal
  persons?: { id: string; name: string }[];  // конкретные люди (для personal)
};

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

export type DynKind = 'better' | 'same' | 'worse';
export const DYN_OPTIONS: { key: DynKind; label: string; mark: string }[] = [
  { key: 'better', label: 'лучше', mark: '↑' },
  { key: 'same', label: 'так же', mark: '=' },
  { key: 'worse', label: 'хуже', mark: '↓' },
];
export function dynLabel(d: string | null | undefined): string {
  return DYN_OPTIONS.find((o) => o.key === d)?.label ?? '';
}

export type EpisodeSymptom = {
  id: string;
  symptom_id: string;
  appeared_at: string | null;
  disappeared_at: string | null;
  current_state_id: string | null;
  current_states?: string | null;   // несколько состояний, id через запятую
  current_value?: number | null;     // число (симптом-значение)
  current_dynamic?: string | null;
  symptom: { id: string; name: string } | null;
  current_state?: { name: string } | null;
};

// Элемент «что лечим сейчас» в инциденте.
export type EpisodeTreatmentItem = {
  id: string;
  episode_id: string;
  symptom_id: string | null;
  group_name: string | null;
  label: string | null;
  medicine_id: string | null;
  active: boolean;
  sort_order: number;
};

// ---------- Инцидент: режим, темп, события, назначения ----------

export const SPECIALTIES = ['Педиатр', 'Терапевт', 'Отоларинголог (ЛОР)', 'Пульмонолог', 'Хирург', 'Гинеколог', 'Кардиолог'];

export function episodeModeLabel(m: string | null | undefined): string {
  return m === 'prescription' ? 'по назначению' : 'по схеме';
}

// «Как идём» — темп следования (без отметки каждого шага).
export type Pace = 'normal' | 'more' | 'less' | 'pause';
export const PACE_OPTIONS: { key: Pace; label: string }[] = [
  { key: 'normal', label: 'по схеме' },
  { key: 'more', label: 'чуть чаще' },
  { key: 'less', label: 'чуть реже' },
  { key: 'pause', label: 'пауза' },
];
export function paceLabel(p: string | null | undefined): string {
  return PACE_OPTIONS.find((o) => o.key === p)?.label ?? 'по схеме';
}

export type ModeLog = { id: string; at: string; mode: string; note: string | null };

export type EpisodeEvent = {
  id: string;
  at: string;
  type: string;
  text: string | null;
  symptom_id: string | null;
  symptom?: { name: string } | null;
};

// Позиция назначения — конкретное лекарство (из аптечки или заведённое) + как принимать.
export type PrescriptionItem = {
  id: string;
  medicine_id: string | null;
  free_text: string | null;
  regimen: string | null;
  sort_order?: number;
  medicine?: { name: string } | null;
};

export type PrescriptionRow = {
  id: string;
  issued_at: string;
  diagnosis: string | null;
  regimen_text: string | null;
  free_text: string | null;
  doctor?: { name: string; specialty: string | null } | null;
  items?: PrescriptionItem[];
  symptoms?: { id: string; name: string }[];
};

// ---------- Болезни-шаблоны (название + набор симптомов + для кого) ----------
export type Illness = {
  id: string;
  name: string;
  audience_scope: string | null;
  symptoms?: { id: string; name: string }[];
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

// ---------- Схемы v2: ветки, действия, условия к врачу ----------

// Операторы сравнения для числовых симптомов (температура и т.п.).
export type ValueOp = '>' | '>=' | '=' | '<=' | '<';
export const VALUE_OPS: ValueOp[] = ['>', '>=', '=', '<=', '<'];

// Слоты расписания действия (хранятся строкой через запятую, напр. "morning,evening").
export type Slot = 'morning' | 'day' | 'evening' | 'night';
export const SLOT_OPTIONS: { key: Slot; label: string }[] = [
  { key: 'morning', label: 'утро' },
  { key: 'day', label: 'день' },
  { key: 'evening', label: 'вечер' },
  { key: 'night', label: 'ночь' },
];
export function parseSlots(slots: string | null | undefined): Slot[] {
  if (!slots) return [];
  const set = slots.split(',').map((x) => x.trim());
  return SLOT_OPTIONS.map((o) => o.key).filter((k) => set.includes(k));
}
export function slotsLabel(slots: string | null | undefined): string {
  const keys = parseSlots(slots);
  return SLOT_OPTIONS.filter((o) => keys.includes(o.key)).map((o) => o.label).join(' · ');
}

// Ветка схемы: «если симптом [= состояние | op значение] → действия».
export type SchemeBranch = {
  id: string;
  scheme_id: string;
  symptom_id: string | null;
  state_id: string | null;
  value_op: string | null;
  value_num: number | null;
  title: string | null;
  sort_order: number;
};

// Действие внутри ветки: текст и/или лекарство, деталь (доза), расписание (слоты).
export type SchemeAction = {
  id: string;
  branch_id: string;
  sort_order: number;
  text: string | null;
  medicine_id: string | null;
  detail: string | null;
  slots: string | null;
  medicine?: { name: string } | null;
};

// Условие «повод обратиться к врачу».
export type RedflagKind = 'threshold' | 'state' | 'duration';
export const REDFLAG_KIND_OPTIONS: { key: RedflagKind; label: string; hint: string }[] = [
  { key: 'threshold', label: 'значение выше/ниже', hint: 'температура > 38,5' },
  { key: 'state', label: 'появилось состояние', hint: 'например, сыпь' },
  { key: 'duration', label: 'держится дольше N дней', hint: 'температура дольше 3 дней' },
];
export function redflagKindLabel(k: RedflagKind | string | null | undefined): string {
  return REDFLAG_KIND_OPTIONS.find((o) => o.key === k)?.label ?? 'условие';
}

export type SchemeRedflag = {
  id: string;
  scheme_id: string;
  symptom_id: string | null;
  rule_kind: RedflagKind;
  value_op: string | null;
  value_num: number | null;
  state_id: string | null;
  days: number | null;
  text: string | null;
  sort_order: number;
};

// ---------- Лечение по состояниям (этап B) ----------

// Источник элемента лечения — для мягкой подписи «к проверке».
export type TreatmentSource = 'home' | 'doctor' | 'instruction';
export const SOURCE_OPTIONS: { key: TreatmentSource; label: string; hint: string }[] = [
  { key: 'home', label: 'домашний опыт', hint: 'как мы обычно лечим' },
  { key: 'doctor', label: 'назначение врача', hint: 'по назначению' },
  { key: 'instruction', label: 'по инструкции', hint: 'из инструкции к препарату' },
];
export function sourceLabel(s: TreatmentSource | string | null | undefined): string {
  return SOURCE_OPTIONS.find((o) => o.key === s)?.label ?? 'домашний опыт';
}

// Процедура: упорядоченные шаги за один подход, со своим «как часто».
export type TreatmentProcedure = {
  id: string;
  symptom_id: string;
  state_id: string | null;        // null = база симптома
  name: string;
  goal: string | null;
  schedule_text: string | null;
  slots: string | null;
  check_text: string | null;
  source: string;
  sort_order: number;
  steps?: TreatmentStep[];
};

// Шаг процедуры: порядок, роль, средство/категория/текст, инструкция, условие, лимит, источник.
export type TreatmentStep = {
  id: string;
  procedure_id: string;
  position: number;
  role: string | null;
  medicine_id: string | null;
  category_id: string | null;
  free_text: string | null;
  instruction: string | null;
  condition: string | null;
  course_limit: string | null;
  source: string;
  medicine?: { name: string } | null;
  category?: { name: string } | null;
};

// Отдельный приём: вне процедуры, своё расписание.
export type TreatmentIntake = {
  id: string;
  symptom_id: string;
  state_id: string | null;        // null = база симптома
  medicine_id: string | null;
  category_id: string | null;
  free_text: string | null;
  dose: string | null;
  schedule_text: string | null;
  slots: string | null;
  method: string | null;
  course_limit: string | null;
  source: string;
  sort_order: number;
  medicine?: { name: string } | null;
  category?: { name: string } | null;
};

// Что показываем для одного симптома: процедуры (с шагами) + отдельные приёмы.
export type TreatmentContent = {
  procedures: TreatmentProcedure[];
  intakes: TreatmentIntake[];
};

// ---------- Когда к врачу (поводы на симптоме) ----------

export type RedflagWho = 'all' | 'children' | 'adults';
export const REDFLAG_WHO_OPTIONS: { key: RedflagWho; label: string }[] = [
  { key: 'all', label: 'все' },
  { key: 'children', label: 'дети' },
  { key: 'adults', label: 'взрослые' },
];
export function redflagWhoLabel(w: string | null | undefined): string {
  return REDFLAG_WHO_OPTIONS.find((o) => o.key === w)?.label ?? 'все';
}

export type RedflagRuleKind = 'free' | 'threshold' | 'duration' | 'no_improvement' | 'state' | 'appears';
export const REDFLAG_RULE_OPTIONS: { key: RedflagRuleKind; label: string; hint: string }[] = [
  { key: 'free', label: 'просто повод', hint: 'текстом, напр. «заложенность не вычищается»' },
  { key: 'threshold', label: 'значение', hint: 'напр. температура > 38.5' },
  { key: 'duration', label: 'держится дольше', hint: 'дольше N дней' },
  { key: 'no_improvement', label: 'нет улучшения', hint: 'за N дней легче не стало' },
  { key: 'state', label: 'появилось состояние', hint: 'напр. «зелёные»' },
  { key: 'appears', label: 'двойной симптом', hint: 'появился другой симптом (ухо, кашель)' },
];
export function redflagRuleLabel(k: string | null | undefined): string {
  return REDFLAG_RULE_OPTIONS.find((o) => o.key === k)?.label ?? 'повод';
}

export type SymptomRedflag = {
  id: string;
  symptom_id: string;
  kind: string;
  value_op: string | null;
  value_num: number | null;
  days: number | null;
  state_id: string | null;
  appears_symptom_id: string | null;
  who: string;
  text: string | null;
  sort_order: number;
  state?: { name: string } | null;
  appears_symptom?: { name: string } | null;
};
