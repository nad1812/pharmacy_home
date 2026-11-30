import { supabase } from './supabase';
import type {
  Person, StoragePlace, PackageRow, StockState,
  Symptom, SymptomKind, SymptomState, EquivalentGroup, Scheme, SchemeItem, SchemeItemStatus, SchemeItemKind, Medicine,
  MedicineAudience, MedicineSection, PackageKind, MedicineCategory, NewMedicine, ReplacementKind,
  Episode, EpisodeSymptom, FamilyOverview, Avail,
  TreatmentProcedure, TreatmentStep, TreatmentIntake, TreatmentContent, SymptomRedflag,
  ModeLog, EpisodeEvent, PrescriptionRow, Illness, EpisodeTreatmentItem,
} from '../types';
import { availFromStock, availRank, schemeItemLabel, DEFAULT_CATEGORIES, BASE_SYMPTOMS } from '../types';

export type NotReadyScheme = { schemeId: string; name: string; personName: string; needed: string[] };

export async function getMyPerson(): Promise<Person | null> {
  const { data: u } = await supabase.auth.getUser();
  const uid = u.user?.id;
  if (!uid) return null;
  const { data, error } = await supabase
    .from('person')
    .select('*')
    .eq('auth_user_id', uid)
    .maybeSingle();
  if (error) throw error;
  return (data as Person | null) ?? null;
}

export async function createFamily(familyName: string, ownerName: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_family', {
    p_family_name: familyName,
    p_owner_name: ownerName,
  });
  if (error) throw error;
  return data as string;
}

// Есть ли уже хоть одна семья (для регистрации: семья создаётся один раз).
export async function hasAnyFamily(): Promise<boolean> {
  const { data, error } = await supabase.rpc('has_any_family');
  if (error) throw error;
  return Boolean(data);
}

// Сброс пароля по почте (фактическая отправка письма — если в Supabase настроен SMTP).
export async function resetPassword(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error) throw error;
}

export async function listFamilyMembers(familyId: string): Promise<Person[]> {
  const { data, error } = await supabase
    .from('person')
    .select('*')
    .eq('family_id', familyId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as Person[];
}

export async function addPerson(familyId: string, name: string, type: 'adult' | 'child'): Promise<void> {
  const { error } = await supabase.from('person').insert({ family_id: familyId, name, type });
  if (error) throw error;
}

export async function listStoragePlaces(familyId: string): Promise<StoragePlace[]> {
  const { data, error } = await supabase
    .from('storage_place')
    .select('*')
    .eq('family_id', familyId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as StoragePlace[];
}

export async function addStoragePlace(familyId: string, name: string): Promise<StoragePlace> {
  const { data, error } = await supabase
    .from('storage_place')
    .insert({ family_id: familyId, name })
    .select()
    .single();
  if (error) throw error;
  return data as StoragePlace;
}

// Прикрепить категории отдельными запросами (без embed — надёжно к схеме/кешу).
async function attachCategories(familyId: string, meds: any[]): Promise<void> {
  const list = meds.filter(Boolean);
  if (list.length === 0) return;
  const [linksRes, catsRes] = await Promise.all([
    supabase.from('medicine_category_link').select('medicine_id, category_id').eq('family_id', familyId),
    supabase.from('medicine_category').select('id, name').eq('family_id', familyId),
  ]);
  if (linksRes.error) throw linksRes.error;
  if (catsRes.error) throw catsRes.error;
  const catById = new Map<string, { id: string; name: string }>(
    (catsRes.data ?? []).map((c: any) => [c.id as string, { id: c.id as string, name: c.name as string }]),
  );
  const byMed = new Map<string, { id: string; name: string }[]>();
  for (const l of (linksRes.data ?? []) as any[]) {
    const c = catById.get(l.category_id);
    if (!c) continue;
    if (!byMed.has(l.medicine_id)) byMed.set(l.medicine_id, []);
    byMed.get(l.medicine_id)!.push(c);
  }
  for (const m of list) m.categories = byMed.get(m.id) ?? [];
}

// Прикрепить людей «для кого» (medicine_person) отдельными запросами.
async function attachPersons(familyId: string, meds: any[]): Promise<void> {
  const list = meds.filter(Boolean);
  if (list.length === 0) return;
  const [linksRes, pplRes] = await Promise.all([
    supabase.from('medicine_person').select('medicine_id, person_id').eq('family_id', familyId),
    supabase.from('person').select('id, name').eq('family_id', familyId),
  ]);
  if (linksRes.error) throw linksRes.error;
  if (pplRes.error) throw pplRes.error;
  const byId = new Map<string, { id: string; name: string }>(
    (pplRes.data ?? []).map((p: any) => [p.id as string, { id: p.id as string, name: p.name as string }]),
  );
  const byMed = new Map<string, { id: string; name: string }[]>();
  for (const l of (linksRes.data ?? []) as any[]) {
    const p = byId.get(l.person_id);
    if (!p) continue;
    if (!byMed.has(l.medicine_id)) byMed.set(l.medicine_id, []);
    byMed.get(l.medicine_id)!.push(p);
  }
  for (const m of list) m.persons = byMed.get(m.id) ?? [];
}

export async function listPackages(familyId: string): Promise<PackageRow[]> {
  const { data, error } = await supabase
    .from('package')
    .select(
      '*, medicine:medicine_id(id, name, dosage, form, manufacturer, audience, equivalent_group_id, section, active_ingredient, purpose, usage_rules, description, notes, primary_category_id, keep_stock, stock_target, check_expiry, expiry_warn_months, check_after_open, open_life_days, check_usage, usage_check_days, audience_scope, kind, pack_qty, pack_unit, scheme_linked, illness_check_days, entered_by), storage_place:storage_place_id(*), origin_prescription:origin_prescription_id(id, date:issued_at, diagnosis)',
    )
    .eq('family_id', familyId)
    .order('added_at', { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as any[];
  await attachCategories(familyId, rows.map((r) => r.medicine));
  await attachPersons(familyId, rows.map((r) => r.medicine));
  return rows as unknown as PackageRow[];
}

export async function listMedicines(familyId: string): Promise<Medicine[]> {
  const { data, error } = await supabase
    .from('medicine')
    .select('id, name, dosage, form, manufacturer, audience, equivalent_group_id, section, active_ingredient, purpose, usage_rules, description, notes, primary_category_id, keep_stock, stock_target, check_expiry, expiry_warn_months, check_after_open, open_life_days, check_usage, usage_check_days, audience_scope, kind, pack_qty, pack_unit, scheme_linked, illness_check_days, entered_by')
    .eq('family_id', familyId)
    .order('name');
  if (error) throw error;
  const rows = (data ?? []) as any[];
  await attachCategories(familyId, rows);
  await attachPersons(familyId, rows);
  return rows as unknown as Medicine[];
}

// Где используется средство: в лечении каких симптомов и в каких назначениях врача.
export type MedicineUsage = {
  symptoms: { id: string; name: string }[];
  prescriptions: { id: string; date: string | null; diagnosis: string | null; doctor: string | null }[];
};
export async function listMedicineUsage(familyId: string, medicineId: string): Promise<MedicineUsage> {
  const symMap = new Map<string, string>();
  // 1) приёмы (treatment_intake) — прямой symptom_id
  const { data: ins } = await supabase
    .from('treatment_intake')
    .select('symptom:symptom_id(id, name)')
    .eq('family_id', familyId)
    .eq('medicine_id', medicineId);
  for (const r of (ins ?? []) as any[]) {
    const sx = r.symptom;
    if (sx?.id) symMap.set(sx.id, sx.name);
  }
  // 2) шаги процедур (treatment_step) — через процедуру к её симптому
  const { data: steps } = await supabase
    .from('treatment_step')
    .select('procedure:procedure_id(symptom:symptom_id(id, name))')
    .eq('medicine_id', medicineId);
  for (const r of (steps ?? []) as any[]) {
    const sx = r.procedure?.symptom;
    if (sx?.id) symMap.set(sx.id, sx.name);
  }
  // 3) назначения врача (prescription_item → prescription)
  const { data: pis } = await supabase
    .from('prescription_item')
    .select('prescription:prescription_id(id, issued_at, diagnosis, doctor:doctor_id(name, specialty))')
    .eq('family_id', familyId)
    .eq('medicine_id', medicineId);
  const presMap = new Map<string, { id: string; date: string | null; diagnosis: string | null; doctor: string | null }>();
  for (const r of (pis ?? []) as any[]) {
    const p = r.prescription;
    if (!p?.id) continue;
    presMap.set(p.id, {
      id: p.id,
      date: p.issued_at ?? null,
      diagnosis: p.diagnosis ?? null,
      doctor: p.doctor?.name ?? p.doctor?.specialty ?? null,
    });
  }
  const prescriptions = Array.from(presMap.values()).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return { symptoms: Array.from(symMap, ([id, name]) => ({ id, name })), prescriptions };
}

// ---------- Категории средства (справочник) ----------

export async function listCategories(familyId: string): Promise<MedicineCategory[]> {
  const { data, error } = await supabase
    .from('medicine_category')
    .select('id, name, sort_order')
    .eq('family_id', familyId)
    .order('sort_order')
    .order('name');
  if (error) throw error;
  return (data ?? []) as MedicineCategory[];
}

// Категорию — с заглавной буквы (первый символ), остальное как есть.
function capFirst(name: string): string {
  const t = (name ?? '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

export async function addCategory(familyId: string, name: string): Promise<MedicineCategory> {
  const { data, error } = await supabase
    .from('medicine_category')
    .insert({ family_id: familyId, name: capFirst(name) })
    .select('id, name, sort_order')
    .single();
  if (error) throw error;
  return data as MedicineCategory;
}

export async function renameCategory(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('medicine_category').update({ name: capFirst(name) }).eq('id', id);
  if (error) throw error;
}

export async function deleteCategory(id: string): Promise<void> {
  const { error } = await supabase.from('medicine_category').delete().eq('id', id);
  if (error) throw error;
}

// Добавить недостающие стандартные категории. Возвращает, сколько добавлено.
export async function seedDefaultCategories(familyId: string): Promise<number> {
  const existing = await listCategories(familyId);
  const have = new Set(existing.map((c) => c.name.toLowerCase().trim()));
  const toAdd = DEFAULT_CATEGORIES.filter((n) => !have.has(n.toLowerCase()));
  if (toAdd.length === 0) return 0;
  const base = existing.length;
  const rows = toAdd.map((name, i) => ({ family_id: familyId, name: capFirst(name), sort_order: base + i }));
  const { error } = await supabase.from('medicine_category').insert(rows);
  if (error) throw error;
  return toAdd.length;
}

// ---------- Классификация упаковки / средства ----------

export async function setPackageKind(pkgId: string, kind: PackageKind): Promise<void> {
  const { error } = await supabase.from('package').update({ kind }).eq('id', pkgId);
  if (error) throw error;
}

export async function setMedicineSection(medicineId: string, section: MedicineSection): Promise<void> {
  const { error } = await supabase.from('medicine').update({ section }).eq('id', medicineId);
  if (error) throw error;
}

// Главная категория средства (группа в списке).
export async function setPrimaryCategory(medicineId: string, categoryId: string | null): Promise<void> {
  const { error } = await supabase.from('medicine').update({ primary_category_id: categoryId }).eq('id', medicineId);
  if (error) throw error;
}

// Заменить набор категорий средства (множественные).
export async function setMedicineCategories(
  familyId: string,
  medicineId: string,
  categoryIds: string[],
): Promise<void> {
  const { error: eDel } = await supabase.from('medicine_category_link').delete().eq('medicine_id', medicineId);
  if (eDel) throw eDel;
  if (categoryIds.length) {
    const rows = categoryIds.map((cid) => ({ family_id: familyId, medicine_id: medicineId, category_id: cid }));
    const { error: eIns } = await supabase.from('medicine_category_link').insert(rows);
    if (eIns) throw eIns;
  }
}

// «Для кого» — заменить набор людей средства (используется при scope = personal).
export async function setMedicinePersons(
  familyId: string,
  medicineId: string,
  personIds: string[],
): Promise<void> {
  const { error: eDel } = await supabase.from('medicine_person').delete().eq('medicine_id', medicineId);
  if (eDel) throw eDel;
  if (personIds.length) {
    const rows = personIds.map((pid) => ({ family_id: familyId, medicine_id: medicineId, person_id: pid }));
    const { error: eIns } = await supabase.from('medicine_person').insert(rows);
    if (eIns) throw eIns;
  }
}

// Поля средства для правки из карточки.
export type MedicinePatch = {
  name?: string;
  section?: MedicineSection;
  audience_scope?: string;
  form?: string | null;
  active_ingredient?: string | null;
  dosage?: string | null;
  pack_qty?: number | null;
  pack_unit?: string | null;
  purpose?: string | null;
  usage_rules?: string | null;
  description?: string | null;
  notes?: string | null;
  primary_category_id?: string | null;
  keep_stock?: boolean;
  stock_target?: number | null;
  check_expiry?: boolean;
  expiry_warn_months?: number | null;
  check_after_open?: boolean;
  open_life_days?: number | null;
  check_usage?: boolean;
  usage_check_days?: number | null;
  scheme_linked?: boolean;
  illness_check_days?: number | null;
  entered_by?: string | null;
};

export async function updateMedicine(medicineId: string, patch: MedicinePatch): Promise<void> {
  const { error } = await supabase.from('medicine').update(patch).eq('id', medicineId);
  if (error) throw error;
}

// Создать средство со всеми полями карточки (режим «Завести»). Возвращает id.
export async function createMedicineRow(
  familyId: string,
  fields: MedicinePatch & { name: string; kind?: PackageKind },
): Promise<string> {
  const { data, error } = await supabase
    .from('medicine')
    .insert({ family_id: familyId, source: 'manual', confirmed: true, ...fields })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

// ---------- Аналитика ----------

export type UsageRow = { medicine_id: string; created_at: string };
export async function listUsageSince(familyId: string, sinceISO: string): Promise<UsageRow[]> {
  const { data, error } = await supabase
    .from('usage')
    .select('medicine_id, created_at')
    .eq('family_id', familyId)
    .gte('created_at', sinceISO);
  if (error) throw error;
  return (data ?? []) as UsageRow[];
}

export type EpisodeLite = { person_id: string; started_at: string; diagnosis: string | null; person: { name: string } | null };
export async function listEpisodesSince(familyId: string, sinceISO: string): Promise<EpisodeLite[]> {
  const { data, error } = await supabase
    .from('episode')
    .select('person_id, started_at, diagnosis, person:person_id(name)')
    .eq('family_id', familyId)
    .gte('started_at', sinceISO);
  if (error) throw error;
  return (data ?? []) as unknown as EpisodeLite[];
}

export type PurchaseLite = { purchased_at: string; total_price: number | null };
export async function listPurchasesSince(familyId: string, sinceISO: string): Promise<PurchaseLite[]> {
  const { data, error } = await supabase
    .from('purchase')
    .select('purchased_at, total_price')
    .eq('family_id', familyId)
    .gte('purchased_at', sinceISO);
  if (error) throw error;
  return (data ?? []) as PurchaseLite[];
}

export async function countPrescriptions(familyId: string): Promise<number> {
  return countRows('prescription', (q) => q.eq('family_id', familyId));
}

export type SchemeLite = { id: string; name: string; person: { name: string } | null };
export async function listSchemesAll(familyId: string): Promise<SchemeLite[]> {
  const { data, error } = await supabase
    .from('scheme')
    .select('id, name, person:person_id(name)')
    .eq('family_id', familyId);
  if (error) throw error;
  return (data ?? []) as unknown as SchemeLite[];
}

// Тип запаса — свойство средства; каскадом ставим и на все его упаковки (для списка).
export async function setMedicineKind(medicineId: string, kind: PackageKind): Promise<void> {
  const { error: e1 } = await supabase.from('medicine').update({ kind }).eq('id', medicineId);
  if (e1) throw e1;
  const { error: e2 } = await supabase.from('package').update({ kind }).eq('medicine_id', medicineId);
  if (e2) throw e2;
}

// Поля упаковки для правки из карточки (факты).
export type PackagePatch = {
  stock_state?: StockState;
  storage_place_id?: string | null;
  expiry_date?: string | null;
  opened_at?: string | null;
  dosage?: string | null;
  quantity?: number | null;
  quantity_unit?: string | null;
  note?: string | null;
  purchased_by?: string | null;
  entered_by?: string | null;
  origin_prescription_id?: string | null;
};

export async function updatePackage(pkgId: string, patch: PackagePatch): Promise<void> {
  const { error } = await supabase.from('package').update(patch).eq('id', pkgId);
  if (error) throw error;
}

export async function addPackage(
  familyId: string,
  medicineId: string,
  kind: PackageKind,
  patch: PackagePatch,
): Promise<string> {
  const { data, error } = await supabase
    .from('package')
    .insert({ family_id: familyId, medicine_id: medicineId, kind, ...patch, stock_state: patch.stock_state ?? 'new' })
    .select('id')
    .single();
  if (error) throw error;
  const pkgId = (data as { id: string }).id;
  await supabase.from('stock_state_log').insert({
    family_id: familyId, package_id: pkgId, state: patch.stock_state ?? 'new', source: 'manual', reason: 'added',
  });
  return pkgId;
}

// Завести новое лекарство как «остаток от лечения» (из назначения): средство + упаковка-остаток.
// По умолчанию статус «надо купить» (упаковка пустая) + причина = назначение (origin_prescription_id).
// Если лекарство уже куплено — пользователь сам выставит статус на карточке.
export async function createLeftoverMedicine(
  familyId: string, name: string, originPrescriptionId?: string | null,
): Promise<string> {
  const medId = await createMedicineRow(familyId, { name: name.trim(), kind: 'leftover', section: 'medicine', audience_scope: 'all' });
  try {
    await addPackage(familyId, medId, 'leftover', { stock_state: 'empty', origin_prescription_id: originPrescriptionId ?? null });
  } catch { /* мягко: средство заведено, упаковку добавят позже */ }
  return medId;
}

export async function deletePackage(pkgId: string): Promise<void> {
  const { error } = await supabase.from('package').delete().eq('id', pkgId);
  if (error) throw error;
}

// Позиция покупки: что купили и сколько упаковок.
export type PurchaseLine = {
  medicineId: string;
  dosage?: string | null;
  price?: number | null;      // цена за упаковку
  qty: number;                // сколько штук (упаковок)
  expiry?: string | null;     // срок годности (YYYY-MM-DD)
  storagePlaceId?: string | null;
  note?: string | null;       // напр. «полный аналог: Бурбус»
};

// Записать покупку: добавляет упаковки к существующим средствам (не пересоздаёт
// средство), пишет purchase + purchase_item, проставляет кто покупал/вводил.
export async function recordPurchase(
  familyId: string,
  opts: { buyerId: string | null; enteredById: string | null; purchasedAt: string; lines: PurchaseLine[] },
): Promise<void> {
  const lines = opts.lines.filter((l) => l.medicineId && (l.qty || 1) > 0);
  if (lines.length === 0) return;
  const total = lines.reduce((sSum, l) => sSum + (l.price ?? 0) * Math.max(1, l.qty || 1), 0);

  const { data: pur, error: ep } = await supabase
    .from('purchase')
    .insert({ family_id: familyId, buyer_id: opts.buyerId, purchased_at: opts.purchasedAt, total_price: total || null })
    .select('id')
    .single();
  if (ep) throw ep;
  const purchaseId = (pur as { id: string }).id;

  for (const l of lines) {
    const qty = Math.max(1, l.qty || 1);
    const { data: pi, error: epi } = await supabase
      .from('purchase_item')
      .insert({ family_id: familyId, purchase_id: purchaseId, medicine_id: l.medicineId, price: l.price ?? null, quantity: qty })
      .select('id')
      .single();
    if (epi) throw epi;
    const purchaseItemId = (pi as { id: string }).id;

    for (let k = 0; k < qty; k++) {
      const { data: pkg, error: e2 } = await supabase
        .from('package')
        .insert({
          family_id: familyId,
          medicine_id: l.medicineId,
          stock_state: 'new',
          kind: 'maintained',
          dosage: l.dosage ?? null,
          expiry_date: l.expiry ?? null,
          storage_place_id: l.storagePlaceId ?? null,
          note: l.note ?? null,
          purchased_by: opts.buyerId,
          entered_by: opts.enteredById,
          purchase_item_id: purchaseItemId,
        })
        .select('id')
        .single();
      if (e2) throw e2;
      await supabase.from('stock_state_log').insert({
        family_id: familyId, package_id: (pkg as { id: string }).id, state: 'new', source: 'purchase', reason: 'purchased',
      });
    }
  }
}

// Создать лекарство в справочнике (без упаковки/запаса) — напр. прямо из схемы.
export async function createMedicine(
  familyId: string,
  m: { name: string; dosage?: string; form?: string; manufacturer?: string; audience?: MedicineAudience | null },
): Promise<Medicine> {
  const { data, error } = await supabase
    .from('medicine')
    .insert({
      family_id: familyId,
      name: m.name,
      dosage: m.dosage || null,
      form: m.form || null,
      manufacturer: m.manufacturer || null,
      audience: m.audience ?? null,
      source: 'manual',
      confirmed: true,
    })
    .select('id, name, dosage, form, manufacturer, audience')
    .single();
  if (error) throw error;
  return data as Medicine;
}

export async function listEquivalentGroups(familyId: string): Promise<EquivalentGroup[]> {
  const { data, error } = await supabase
    .from('equivalent_group')
    .select('id, name')
    .eq('family_id', familyId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as EquivalentGroup[];
}

function numOrNull(v: string | null | undefined): number | null {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isNaN(n) ? null : n;
}

// Создать средство + упаковку по карточке «Завести». Возвращает мягкое
// предупреждение, если что-то необязательное не удалось (напр. привязка замены),
// но само средство при этом сохранено.
export async function createMedicinePackage(
  familyId: string,
  personId: string,
  inp: NewMedicine,
): Promise<{ warning?: string }> {
  const { data: med, error: e1 } = await supabase
    .from('medicine')
    .insert({
      family_id: familyId,
      name: inp.name,
      section: inp.section ?? 'medicine',
      audience: inp.audience ?? null,
      form: inp.form || null,
      active_ingredient: inp.activeIngredient || null,
      dosage: inp.dosage || null,
      purpose: inp.purpose || null,
      usage_rules: inp.usageRules || null,
      description: inp.description || null,
      source: 'manual',
      confirmed: true,
    })
    .select('id, name, active_ingredient, dosage, form, equivalent_group_id')
    .single();
  if (e1) throw e1;

  // Категории (множественные) → связка.
  if (inp.categoryIds && inp.categoryIds.length) {
    const links = inp.categoryIds.map((cid) => ({ family_id: familyId, medicine_id: med.id, category_id: cid }));
    const { error: eLink } = await supabase.from('medicine_category_link').insert(links);
    if (eLink) throw eLink;
  }

  // Покупка (необязательно) → создаёт purchase + purchase_item.
  let purchaseItemId: string | null = null;
  const price = numOrNull(inp.price);
  if (price != null || inp.purchasedAt) {
    const { data: pur, error: ep } = await supabase
      .from('purchase')
      .insert({
        family_id: familyId,
        buyer_id: personId,
        purchased_at: inp.purchasedAt || new Date().toISOString().slice(0, 10),
        total_price: price,
      })
      .select('id')
      .single();
    if (ep) throw ep;
    const { data: pi, error: epi } = await supabase
      .from('purchase_item')
      .insert({ family_id: familyId, purchase_id: pur.id, medicine_id: med.id, price, quantity: 1 })
      .select('id')
      .single();
    if (epi) throw epi;
    purchaseItemId = pi.id;
  }

  const { data: pkg, error: e2 } = await supabase
    .from('package')
    .insert({
      family_id: familyId,
      medicine_id: med.id,
      stock_state: inp.stock,
      kind: inp.kind ?? 'maintained',
      quantity: numOrNull(inp.quantity),
      quantity_unit: inp.quantityUnit || null,
      storage_place_id: inp.storagePlaceId,
      expiry_date: inp.expiry || null,
      opened_at: inp.openedAt || null,
      open_life_months: inp.openLifeMonths ?? null,
      check_expiry: inp.checkExpiry ?? true,
      check_after_open: inp.checkAfterOpen ?? false,
      check_quantity: inp.checkQuantity ?? true,
      purchase_item_id: purchaseItemId,
    })
    .select('id')
    .single();
  if (e2) throw e2;

  await supabase.from('stock_state_log').insert({
    family_id: familyId,
    package_id: pkg.id,
    state: inp.stock,
    source: 'manual',
    reason: 'added',
  });

  // Замена — best-effort: не роняем сохранённое средство.
  if (inp.replacement?.medicineId) {
    try {
      await linkReplacement(familyId, med.id, inp.replacement.medicineId, inp.replacement.kind);
    } catch (e: any) {
      return { warning: `Средство сохранено, но замену привязать не удалось: ${e?.message ?? String(e)}` };
    }
  }
  return {};
}

type MedRow = {
  id: string;
  name: string;
  active_ingredient: string | null;
  dosage: string | null;
  form: string | null;
  equivalent_group_id: string | null;
};

// Гарантировать группу эквивалентности у средства (для замены). Вернуть её id.
async function ensureGroup(familyId: string, med: MedRow): Promise<string> {
  if (med.equivalent_group_id) return med.equivalent_group_id;
  const ing = (med.active_ingredient || med.name || 'средство').trim();
  const ins = await supabase
    .from('equivalent_group')
    .insert({ family_id: familyId, name: med.name || ing, active_ingredient: ing, dosage: med.dosage || null, form: med.form || null })
    .select('id')
    .single();
  let gid: string;
  if (ins.error) {
    // возможно уже есть (unique) — найдём
    let q = supabase.from('equivalent_group').select('id').eq('family_id', familyId).eq('active_ingredient', ing);
    q = med.dosage ? q.eq('dosage', med.dosage) : q.is('dosage', null);
    q = med.form ? q.eq('form', med.form) : q.is('form', null);
    const found = await q.maybeSingle();
    if (found.error || !found.data) throw ins.error;
    gid = (found.data as { id: string }).id;
  } else {
    gid = (ins.data as { id: string }).id;
  }
  await supabase.from('medicine').update({ equivalent_group_id: gid }).eq('id', med.id);
  return gid;
}

// Привязать замену: full — общая группа (то же вещество); partial —
// функциональный аналог между группами (та же задача, другое вещество).
export async function linkReplacement(
  familyId: string,
  thisMedId: string,
  otherMedId: string,
  kind: ReplacementKind,
): Promise<void> {
  const { data, error } = await supabase
    .from('medicine')
    .select('id, name, active_ingredient, dosage, form, equivalent_group_id')
    .in('id', [thisMedId, otherMedId]);
  if (error) throw error;
  const rows = (data ?? []) as MedRow[];
  const thisMed = rows.find((r) => r.id === thisMedId);
  const otherMed = rows.find((r) => r.id === otherMedId);
  if (!thisMed || !otherMed) return;

  if (kind === 'full') {
    const gid = otherMed.equivalent_group_id ?? (await ensureGroup(familyId, otherMed));
    await supabase.from('medicine').update({ equivalent_group_id: gid }).eq('id', thisMedId);
  } else {
    const gThis = thisMed.equivalent_group_id ?? (await ensureGroup(familyId, thisMed));
    const gOther = otherMed.equivalent_group_id ?? (await ensureGroup(familyId, otherMed));
    if (gThis === gOther) return;
    const ins = await supabase.from('functional_analog').insert({ family_id: familyId, group_a: gThis, group_b: gOther, note: null });
    if (ins.error && ins.error.code !== '23505') throw ins.error;
  }
}

export async function setPackageState(familyId: string, pkgId: string, state: StockState): Promise<void> {
  const { error: e1 } = await supabase
    .from('package')
    .update({ stock_state: state, last_checked_at: new Date().toISOString() })
    .eq('id', pkgId);
  if (e1) throw e1;
  const { error: e2 } = await supabase.from('stock_state_log').insert({
    family_id: familyId,
    package_id: pkgId,
    state,
    source: 'manual',
    reason: 'manual_check',
  });
  if (e2) throw e2;
}

export async function recordUsage(
  familyId: string,
  personId: string,
  pkg: PackageRow,
  note: string | null,
): Promise<void> {
  const { error } = await supabase.from('usage').insert({
    family_id: familyId,
    person_id: personId,
    package_id: pkg.id,
    medicine_id: pkg.medicine_id,
    note,
  });
  if (error) throw error;
}

// ---------- Обзор для главной ----------

async function countRows(
  table: string,
  build: (q: any) => any,
): Promise<number> {
  try {
    const q = build(supabase.from(table).select('id', { count: 'exact', head: true }));
    const { count, error } = await q;
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export async function familyOverview(familyId: string): Promise<FamilyOverview> {
  const [medicines, lowOrEmpty, toBuy, schemes, activeEpisodes] = await Promise.all([
    countRows('medicine', (q) => q.eq('family_id', familyId)),
    countRows('package', (q) => q.eq('family_id', familyId).in('stock_state', ['low', 'empty'])),
    countRows('shopping_item', (q) => q.eq('family_id', familyId).eq('resolved', false)),
    countRows('standard_scheme', (q) => q.eq('family_id', familyId)),
    countRows('episode', (q) => q.eq('family_id', familyId).eq('status', 'active')),
  ]);
  return { medicines, lowOrEmpty, toBuy, schemes, activeEpisodes };
}

// Схемы, где чего-то не хватает (для «где не готовы к лечению» на главной).
export async function notReadySchemes(familyId: string): Promise<NotReadyScheme[]> {
  const [members, packages] = await Promise.all([listFamilyMembers(familyId), listPackages(familyId)]);
  const medAvail = new Map<string, Avail>();
  const groupAvail = new Map<string, Avail>();
  for (const pkg of packages) {
    const a = availFromStock(pkg.stock_state);
    if (pkg.medicine_id && (!medAvail.has(pkg.medicine_id) || availRank(a) > availRank(medAvail.get(pkg.medicine_id)!))) {
      medAvail.set(pkg.medicine_id, a);
    }
    const gid = pkg.medicine?.equivalent_group_id ?? null;
    if (gid && (!groupAvail.has(gid) || availRank(a) > availRank(groupAvail.get(gid)!))) groupAvail.set(gid, a);
  }
  const out: NotReadyScheme[] = [];
  for (const p of members) {
    const schemes = await listSchemes(familyId, p.id);
    for (const sc of schemes) {
      const items = await listSchemeItems(sc.id);
      const needed: string[] = [];
      for (const it of items) {
        let a: Avail | null = null;
        if (it.medicine_id) a = medAvail.get(it.medicine_id) ?? 'no';
        else if (it.equivalent_group_id) a = groupAvail.get(it.equivalent_group_id) ?? 'no';
        if (a === 'no' || a === 'low') needed.push(schemeItemLabel(it));
      }
      if (needed.length) out.push({ schemeId: sc.id, name: sc.name, personName: p.name, needed });
    }
  }
  return out;
}

// ---------- Эпизоды ----------

export async function listEpisodes(familyId: string): Promise<Episode[]> {
  const { data, error } = await supabase
    .from('episode')
    .select('id, person_id, started_at, ended_at, status, diagnosis, person:person_id(name)')
    .eq('family_id', familyId)
    .order('started_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as Episode[];
}

export async function listActiveEpisodes(familyId: string): Promise<Episode[]> {
  const { data, error } = await supabase
    .from('episode')
    .select('id, person_id, started_at, ended_at, status, diagnosis, person:person_id(name)')
    .eq('family_id', familyId)
    .eq('status', 'active')
    .order('started_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as Episode[];
}

export async function createEpisode(familyId: string, personId: string, startedAt?: string): Promise<string> {
  const date = startedAt || new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from('episode')
    .insert({ family_id: familyId, person_id: personId, started_at: date, status: 'active' })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function finishEpisode(episodeId: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const { error } = await supabase
    .from('episode')
    .update({ status: 'finished', ended_at: today })
    .eq('id', episodeId);
  if (error) throw error;
}

export async function setEpisodeDiagnosis(episodeId: string, diagnosis: string | null): Promise<void> {
  const { error } = await supabase.from('episode').update({ diagnosis }).eq('id', episodeId);
  if (error) throw error;
}

export async function listEpisodeSymptoms(episodeId: string): Promise<EpisodeSymptom[]> {
  const { data, error } = await supabase
    .from('episode_symptom')
    .select('id, symptom_id, appeared_at, disappeared_at, current_state_id, current_states, current_value, current_dynamic, symptom:symptom_id(id, name), current_state:current_state_id(name)')
    .eq('episode_id', episodeId)
    .order('appeared_at');
  if (error) throw error;
  return (data ?? []) as unknown as EpisodeSymptom[];
}

export async function addEpisodeSymptom(familyId: string, episodeId: string, symptomId: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const { error } = await supabase
    .from('episode_symptom')
    .insert({ family_id: familyId, episode_id: episodeId, symptom_id: symptomId, appeared_at: today });
  if (error) throw error;
}

export async function removeEpisodeSymptom(id: string): Promise<void> {
  const { error } = await supabase.from('episode_symptom').delete().eq('id', id);
  if (error) throw error;
}

// Отметить состояние/динамику симптома в инциденте «сегодня».
// Пишем на episode_symptom (для показа) и в лог по дням (история).
export async function markEpisodeSymptom(
  familyId: string,
  episodeSymptomId: string,
  patch: { states?: string[]; value?: number | null; dynamic?: string | null },
): Promise<void> {
  const upd: Record<string, unknown> = {};
  if (patch.states !== undefined) upd.current_states = patch.states.length ? patch.states.join(',') : null;
  if (patch.value !== undefined) upd.current_value = patch.value;
  if (patch.dynamic !== undefined) upd.current_dynamic = patch.dynamic;
  if (Object.keys(upd).length) {
    const { error } = await supabase.from('episode_symptom').update(upd).eq('id', episodeSymptomId);
    if (error) throw error;
  }
  const today = new Date().toISOString().slice(0, 10);
  await supabase.from('episode_symptom_state_log').delete().eq('episode_symptom_id', episodeSymptomId).eq('changed_at', today);
  const { error } = await supabase.from('episode_symptom_state_log').insert({
    family_id: familyId, episode_symptom_id: episodeSymptomId,
    note: patch.states && patch.states.length ? patch.states.join(',') : null,
    dynamic: patch.dynamic ?? null, changed_at: today,
  });
  if (error) throw error;
}

export async function setEpisodeStart(episodeId: string, startedAt: string): Promise<void> {
  const { error } = await supabase.from('episode').update({ started_at: startedAt }).eq('id', episodeId);
  if (error) throw error;
}

// --- Что лечим сейчас (элементы лечения инцидента) ---
export async function listTreatmentItems(episodeId: string): Promise<EpisodeTreatmentItem[]> {
  const { data, error } = await supabase
    .from('episode_treatment_item')
    .select('id, episode_id, symptom_id, group_name, label, medicine_id, active, sort_order')
    .eq('episode_id', episodeId)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as EpisodeTreatmentItem[];
}
// Создать элементы «что лечим» из лечения симптома (один раз на симптом в инциденте).
export async function ensureTreatmentItems(
  familyId: string, episodeId: string, symptomId: string, content: TreatmentContent,
): Promise<void> {
  const { data: have } = await supabase
    .from('episode_treatment_item')
    .select('id')
    .eq('episode_id', episodeId)
    .eq('symptom_id', symptomId)
    .limit(1);
  if (have && have.length) return;
  const rows: Record<string, unknown>[] = [];
  let order = 0;
  const seen = new Set<string>();
  for (const p of content.procedures) {
    const grp = p.schedule_text ? `${p.name} · ${p.schedule_text}` : p.name;
    for (const st of (p.steps ?? [])) {
      const label = st.medicine ? st.medicine.name : (st.category ? `${st.category.name} (категория)` : null);
      if (!label) continue;
      const key = `${grp}|${label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ family_id: familyId, episode_id: episodeId, symptom_id: symptomId, group_name: grp, label, medicine_id: st.medicine_id ?? null, active: false, sort_order: order++ });
    }
  }
  for (const it of content.intakes) {
    const label = it.medicine ? it.medicine.name : (it.category ? `${it.category.name} (категория)` : it.free_text);
    if (!label) continue;
    rows.push({ family_id: familyId, episode_id: episodeId, symptom_id: symptomId, group_name: 'Приёмы', label, medicine_id: it.medicine_id ?? null, active: false, sort_order: order++ });
  }
  if (rows.length) {
    const { error } = await supabase.from('episode_treatment_item').insert(rows);
    if (error) throw error;
  }
}
export async function setTreatmentItemActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.from('episode_treatment_item').update({ active }).eq('id', id);
  if (error) throw error;
}
export async function addTreatmentItem(
  familyId: string, episodeId: string, symptomId: string | null, label: string, medicineId: string | null,
): Promise<void> {
  const { error } = await supabase.from('episode_treatment_item').insert({
    family_id: familyId, episode_id: episodeId, symptom_id: symptomId,
    group_name: 'Добавлено', label, medicine_id: medicineId, active: true, sort_order: 999,
  });
  if (error) throw error;
}
export async function deleteTreatmentItem(id: string): Promise<void> {
  const { error } = await supabase.from('episode_treatment_item').delete().eq('id', id);
  if (error) throw error;
}

// --- Режим и темп инцидента (лог: mode + note=темп) ---
export async function listModeLog(episodeId: string): Promise<ModeLog[]> {
  const { data, error } = await supabase
    .from('episode_mode_log')
    .select('id, at, mode, note')
    .eq('episode_id', episodeId)
    .order('at');
  if (error) throw error;
  return (data ?? []) as ModeLog[];
}
export async function addModeLog(familyId: string, episodeId: string, mode: string, note: string | null): Promise<void> {
  const { error } = await supabase.from('episode_mode_log').insert({ family_id: familyId, episode_id: episodeId, mode, note });
  if (error) throw error;
  await supabase.from('episode').update({ current_mode: mode }).eq('id', episodeId);
}

// --- События инцидента («что было») ---
export async function listEvents(episodeId: string): Promise<EpisodeEvent[]> {
  const { data, error } = await supabase
    .from('episode_event')
    .select('id, at, type, text, symptom_id, symptom:symptom_id(name)')
    .eq('episode_id', episodeId)
    .order('at');
  if (error) throw error;
  return (data ?? []) as unknown as EpisodeEvent[];
}
export async function addEvent(
  familyId: string, episodeId: string,
  ev: { type: string; text?: string | null; symptom_id?: string | null },
): Promise<void> {
  const { error } = await supabase.from('episode_event').insert({
    family_id: familyId, episode_id: episodeId,
    type: ev.type, text: ev.text ?? null, symptom_id: ev.symptom_id ?? null,
  });
  if (error) throw error;
}

// --- Врачи / назначения ---
export async function findOrCreateDoctor(familyId: string, specialty: string): Promise<string> {
  const { data: found } = await supabase
    .from('doctor')
    .select('id')
    .eq('family_id', familyId)
    .eq('specialty', specialty)
    .limit(1)
    .maybeSingle();
  if (found && (found as { id: string }).id) return (found as { id: string }).id;
  const { data, error } = await supabase
    .from('doctor')
    .insert({ family_id: familyId, name: specialty, specialty })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}
export async function listPrescriptions(episodeId: string): Promise<PrescriptionRow[]> {
  const { data, error } = await supabase
    .from('prescription')
    .select('id, issued_at, diagnosis, regimen_text, free_text, doctor:doctor_id(name, specialty), items:prescription_item(id, medicine_id, free_text, regimen, sort_order, medicine:medicine_id(name)), psym:prescription_symptom(symptom:symptom_id(id, name))')
    .eq('episode_id', episodeId)
    .order('issued_at');
  if (error) throw error;
  const rows = (data ?? []) as any[];
  return rows.map((r) => ({
    id: r.id, issued_at: r.issued_at, diagnosis: r.diagnosis,
    regimen_text: r.regimen_text, free_text: r.free_text, doctor: r.doctor ?? null,
    items: ((r.items ?? []) as any[]).slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    symptoms: ((r.psym ?? []) as any[]).map((x) => x.symptom).filter(Boolean),
  })) as unknown as PrescriptionRow[];
}
export async function createPrescription(
  familyId: string, episodeId: string,
  inp: {
    issuedAt: string; doctorId: string | null; diagnosis: string | null;
    regimenText: string | null; freeText: string | null;
    items?: { medicineId: string | null; isNew?: boolean; name?: string | null; freeText?: string | null; regimen?: string | null }[];
    symptomIds?: string[];
  },
): Promise<string> {
  const { data, error } = await supabase
    .from('prescription')
    .insert({
      family_id: familyId, episode_id: episodeId,
      issued_at: inp.issuedAt, doctor_id: inp.doctorId,
      diagnosis: inp.diagnosis, regimen_text: inp.regimenText, free_text: inp.freeText,
    })
    .select('id')
    .single();
  if (error) throw error;
  const presId = (data as { id: string }).id;
  // Собираем позиции; новое лекарство заводим как «остаток» с привязкой к этому назначению.
  const src = inp.items ?? [];
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < src.length; i++) {
    const it = src[i];
    let medId = it.medicineId ?? null;
    if (!medId && it.isNew && it.name && it.name.trim()) {
      medId = await createLeftoverMedicine(familyId, it.name, presId);
    }
    if (!medId && !(it.freeText && it.freeText.trim())) continue;
    rows.push({
      family_id: familyId, prescription_id: presId,
      medicine_id: medId,
      free_text: medId ? null : (it.freeText ?? null),
      regimen: it.regimen ?? null, sort_order: i,
    });
  }
  if (rows.length) {
    const { error: e2 } = await supabase.from('prescription_item').insert(rows);
    if (e2) throw e2;
  }
  const symIds = inp.symptomIds ?? [];
  if (symIds.length) {
    const rows = symIds.map((sid) => ({ family_id: familyId, prescription_id: presId, symptom_id: sid }));
    const { error: e3 } = await supabase.from('prescription_symptom').insert(rows);
    if (e3) throw e3;
  }
  return presId;
}

// ---------- Болезни-шаблоны (на standard_scheme + scheme_symptom, person_id=null) ----------
export async function listIllnesses(familyId: string): Promise<Illness[]> {
  const { data, error } = await supabase
    .from('standard_scheme')
    .select('id, name, audience_scope')
    .eq('family_id', familyId)
    .order('name');
  if (error) throw error;
  const rows = (data ?? []) as Illness[];
  if (!rows.length) return rows;
  const { data: links, error: e2 } = await supabase
    .from('scheme_symptom')
    .select('scheme_id, symptom:symptom_id(id, name)')
    .in('scheme_id', rows.map((r) => r.id));
  if (e2) throw e2;
  const by: Record<string, { id: string; name: string }[]> = {};
  for (const l of (links ?? []) as any[]) {
    if (!by[l.scheme_id]) by[l.scheme_id] = [];
    if (l.symptom) by[l.scheme_id].push(l.symptom);
  }
  for (const r of rows) r.symptoms = by[r.id] ?? [];
  return rows;
}
export async function createIllness(familyId: string, name: string, audienceScope: string, symptomIds: string[]): Promise<string> {
  const { data, error } = await supabase
    .from('standard_scheme')
    .insert({ family_id: familyId, person_id: null, name: name.trim(), audience_scope: audienceScope })
    .select('id')
    .single();
  if (error) throw error;
  const id = (data as { id: string }).id;
  await setIllnessSymptoms(familyId, id, symptomIds);
  return id;
}
export async function setIllnessSymptoms(familyId: string, illnessId: string, symptomIds: string[]): Promise<void> {
  const { error: eDel } = await supabase.from('scheme_symptom').delete().eq('scheme_id', illnessId);
  if (eDel) throw eDel;
  if (symptomIds.length) {
    const rows = symptomIds.map((sid) => ({ family_id: familyId, scheme_id: illnessId, symptom_id: sid }));
    const { error } = await supabase.from('scheme_symptom').insert(rows);
    if (error) throw error;
  }
}
export async function renameIllness(illnessId: string, name: string): Promise<void> {
  const { error } = await supabase.from('standard_scheme').update({ name: name.trim() }).eq('id', illnessId);
  if (error) throw error;
}
export async function deleteIllness(illnessId: string): Promise<void> {
  const { error } = await supabase.from('standard_scheme').delete().eq('id', illnessId);
  if (error) throw error;
}
// Завести «Простуду» один раз, если болезней ещё нет.
export async function seedColdIllness(familyId: string): Promise<boolean> {
  const existing = await listIllnesses(familyId);
  if (existing.length) return false;
  const syms = await listSymptoms(familyId);
  const COLD = ['нос', 'горло', 'температура', 'кашель', 'самочувствие', 'сатурация', 'стул'];
  const ids = syms.filter((x) => COLD.includes(x.name.trim().toLowerCase())).map((x) => x.id);
  await createIllness(familyId, 'Простуда', 'all', ids);
  return true;
}

// ---------- Симптомы и состояния (справочник) ----------

export async function listSymptoms(familyId: string): Promise<Symptom[]> {
  const { data, error } = await supabase
    .from('symptom')
    .select('id, name, kind')
    .eq('family_id', familyId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as Symptom[];
}

export async function addSymptom(
  familyId: string,
  name: string,
  kind: SymptomKind = 'state',
): Promise<Symptom> {
  const { data, error } = await supabase
    .from('symptom')
    .insert({ family_id: familyId, name: capFirst(name), kind })
    .select('id, name, kind')
    .single();
  if (error) throw error;
  return data as Symptom;
}

export async function updateSymptom(
  id: string,
  patch: { name?: string; kind?: SymptomKind },
): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.name != null) row.name = capFirst(patch.name);
  if (patch.kind != null) row.kind = patch.kind;
  if (Object.keys(row).length === 0) return;
  const { error } = await supabase.from('symptom').update(row).eq('id', id);
  if (error) throw error;
}

export async function deleteSymptom(id: string): Promise<void> {
  const { error } = await supabase.from('symptom').delete().eq('id', id);
  if (error) throw error;
}

// Состояния симптомов — все по семье (экран группирует по symptom_id).
export async function listSymptomStates(familyId: string): Promise<SymptomState[]> {
  const { data, error } = await supabase
    .from('symptom_state')
    .select('id, symptom_id, name, sort_order, min_value, max_value')
    .eq('family_id', familyId)
    .order('symptom_id')
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as SymptomState[];
}

export async function addSymptomState(
  familyId: string,
  symptomId: string,
  name: string,
  sortOrder: number,
  minValue: number | null = null,
  maxValue: number | null = null,
): Promise<SymptomState> {
  const { data, error } = await supabase
    .from('symptom_state')
    .insert({ family_id: familyId, symptom_id: symptomId, name: name.trim(), sort_order: sortOrder, min_value: minValue, max_value: maxValue })
    .select('id, symptom_id, name, sort_order, min_value, max_value')
    .single();
  if (error) throw error;
  return data as SymptomState;
}

export async function updateSymptomState(
  id: string,
  patch: { name?: string; sort_order?: number },
): Promise<void> {
  const { error } = await supabase.from('symptom_state').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteSymptomState(id: string): Promise<void> {
  const { error } = await supabase.from('symptom_state').delete().eq('id', id);
  if (error) throw error;
}

// Связь симптом ↔ категории средств (для фильтра лекарств в мастере).
export async function listSymptomCategories(familyId: string): Promise<{ symptom_id: string; category_id: string }[]> {
  const { data, error } = await supabase
    .from('symptom_category')
    .select('symptom_id, category_id')
    .eq('family_id', familyId);
  if (error) throw error;
  return (data ?? []) as { symptom_id: string; category_id: string }[];
}

export async function setSymptomCategories(familyId: string, symptomId: string, categoryIds: string[]): Promise<void> {
  const { error: eDel } = await supabase.from('symptom_category').delete().eq('symptom_id', symptomId);
  if (eDel) throw eDel;
  if (categoryIds.length) {
    const rows = categoryIds.map((cid) => ({ family_id: familyId, symptom_id: symptomId, category_id: cid }));
    const { error } = await supabase.from('symptom_category').insert(rows);
    if (error) throw error;
  }
}

// Завести базовый набор симптомов/состояний/связей. Идемпотентно: существующие
// симптомы не дублируются, недостающие состояния, диапазоны и связи с категориями
// дозаводятся (по имени). Нужные категории создаются при необходимости.
export async function seedBaseSymptoms(familyId: string): Promise<{ symptoms: number; states: number; links: number }> {
  const existing = await listSymptoms(familyId);
  const byName = new Map(existing.map((x) => [x.name.toLowerCase().trim(), x]));
  const allStates = await listSymptomStates(familyId);
  const haveStates = new Map<string, Set<string>>();
  for (const st of allStates) {
    if (!haveStates.has(st.symptom_id)) haveStates.set(st.symptom_id, new Set());
    haveStates.get(st.symptom_id)!.add(st.name.toLowerCase().trim());
  }
  const cats = await listCategories(familyId);
  const catByName = new Map(cats.map((c) => [c.name.toLowerCase().trim(), c]));
  const existingLinks = await listSymptomCategories(familyId);
  const linkSet = new Set(existingLinks.map((l) => `${l.symptom_id}:${l.category_id}`));

  let symptomsAdded = 0;
  let statesAdded = 0;
  let linksAdded = 0;
  for (const base of BASE_SYMPTOMS) {
    let sym = byName.get(base.name.toLowerCase());
    if (!sym) {
      sym = await addSymptom(familyId, base.name, base.kind);
      symptomsAdded += 1;
    }
    const sid = sym.id;
    if (base.states && base.states.length) {
      const have = haveStates.get(sid) ?? new Set<string>();
      const missing = base.states.filter((st) => !have.has(st.name.toLowerCase()));
      if (missing.length) {
        const baseOrder = have.size;
        const rows = missing.map((st, i) => ({
          family_id: familyId,
          symptom_id: sid,
          name: st.name,
          sort_order: baseOrder + i,
          min_value: st.min ?? null,
          max_value: st.max ?? null,
        }));
        const { error } = await supabase.from('symptom_state').insert(rows);
        if (error) throw error;
        statesAdded += missing.length;
      }
    }
    if (base.cats && base.cats.length) {
      for (const catName of base.cats) {
        let cat = catByName.get(catName.toLowerCase());
        if (!cat) {
          cat = await addCategory(familyId, catName);
          catByName.set(catName.toLowerCase(), cat);
        }
        const key = `${sid}:${cat.id}`;
        if (!linkSet.has(key)) {
          const { error } = await supabase.from('symptom_category').insert({ family_id: familyId, symptom_id: sid, category_id: cat.id });
          if (error) throw error;
          linkSet.add(key);
          linksAdded += 1;
        }
      }
    }
  }
  return { symptoms: symptomsAdded, states: statesAdded, links: linksAdded };
}

// ---------- Стандартные схемы ----------

export async function listSchemes(familyId: string, personId: string): Promise<Scheme[]> {
  const { data, error } = await supabase
    .from('standard_scheme')
    .select('id, person_id, name')
    .eq('family_id', familyId)
    .eq('person_id', personId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as Scheme[];
}

export async function createScheme(familyId: string, personId: string, name: string): Promise<Scheme> {
  const { data, error } = await supabase
    .from('standard_scheme')
    .insert({ family_id: familyId, person_id: personId, name })
    .select('id, person_id, name')
    .single();
  if (error) throw error;
  return data as Scheme;
}

export async function deleteScheme(id: string): Promise<void> {
  const { error } = await supabase.from('standard_scheme').delete().eq('id', id);
  if (error) throw error;
}

export async function listSchemeSymptoms(schemeId: string): Promise<{ linkId: string; symptom: Symptom }[]> {
  const { data, error } = await supabase
    .from('scheme_symptom')
    .select('id, symptom:symptom_id(id, name)')
    .eq('scheme_id', schemeId);
  if (error) throw error;
  return ((data ?? []) as any[])
    .filter((r) => r.symptom)
    .map((r) => ({ linkId: r.id as string, symptom: r.symptom as Symptom }));
}

export async function addSchemeSymptom(familyId: string, schemeId: string, symptomId: string): Promise<void> {
  const { error } = await supabase
    .from('scheme_symptom')
    .insert({ family_id: familyId, scheme_id: schemeId, symptom_id: symptomId });
  if (error) throw error;
}

export async function removeSchemeSymptom(linkId: string): Promise<void> {
  const { error } = await supabase.from('scheme_symptom').delete().eq('id', linkId);
  if (error) throw error;
}

export async function listSchemeItems(schemeId: string): Promise<SchemeItem[]> {
  const { data, error } = await supabase
    .from('scheme_item')
    .select('*, medicine:medicine_id(name), equivalent_group:equivalent_group_id(name)')
    .eq('scheme_id', schemeId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as unknown as SchemeItem[];
}

export async function addSchemeItem(
  familyId: string,
  schemeId: string,
  kind: SchemeItemKind,
  value: string,
  status: SchemeItemStatus,
  note: string | null,
): Promise<void> {
  const row: Record<string, unknown> = {
    family_id: familyId,
    scheme_id: schemeId,
    status,
    note: note || null,
    medicine_id: null,
    equivalent_group_id: null,
    free_text: null,
  };
  if (kind === 'medicine') row.medicine_id = value;
  else if (kind === 'group') row.equivalent_group_id = value;
  else row.free_text = value;
  const { error } = await supabase.from('scheme_item').insert(row);
  if (error) throw error;
}

export async function removeSchemeItem(id: string): Promise<void> {
  const { error } = await supabase.from('scheme_item').delete().eq('id', id);
  if (error) throw error;
}

// ---------- Лечение по состояниям (этап B) ----------

const PROC_COLS = 'id, symptom_id, state_id, name, goal, schedule_text, slots, check_text, source, sort_order';
const STEP_COLS = 'id, procedure_id, position, role, medicine_id, category_id, free_text, instruction, condition, course_limit, source, medicine:medicine_id(name), category:category_id(name)';
const INTAKE_COLS = 'id, symptom_id, state_id, medicine_id, category_id, free_text, dose, schedule_text, slots, method, course_limit, source, sort_order, medicine:medicine_id(name), category:category_id(name)';

// Всё лечение одного симптома: процедуры (с шагами) + отдельные приёмы.
export async function loadTreatment(familyId: string, symptomId: string): Promise<TreatmentContent> {
  const { data: procs, error: e1 } = await supabase
    .from('treatment_procedure')
    .select(PROC_COLS)
    .eq('family_id', familyId)
    .eq('symptom_id', symptomId)
    .order('sort_order');
  if (e1) throw e1;
  const procedures = (procs ?? []) as unknown as TreatmentProcedure[];

  const ids = procedures.map((p) => p.id);
  let steps: TreatmentStep[] = [];
  if (ids.length) {
    const { data: st, error: e2 } = await supabase
      .from('treatment_step')
      .select(STEP_COLS)
      .in('procedure_id', ids)
      .order('position');
    if (e2) throw e2;
    steps = (st ?? []) as unknown as TreatmentStep[];
  }
  for (const p of procedures) p.steps = steps.filter((s) => s.procedure_id === p.id);

  const { data: ins, error: e3 } = await supabase
    .from('treatment_intake')
    .select(INTAKE_COLS)
    .eq('family_id', familyId)
    .eq('symptom_id', symptomId)
    .order('sort_order');
  if (e3) throw e3;
  const intakes = (ins ?? []) as unknown as TreatmentIntake[];

  return { procedures, intakes };
}

// --- Процедура ---
export type ProcedurePatch = {
  name?: string;
  state_id?: string | null;
  goal?: string | null;
  schedule_text?: string | null;
  slots?: string | null;
  check_text?: string | null;
  source?: string;
  sort_order?: number;
};
export async function addProcedure(
  familyId: string,
  symptomId: string,
  patch: ProcedurePatch & { name: string },
): Promise<string> {
  const { data, error } = await supabase
    .from('treatment_procedure')
    .insert({ family_id: familyId, symptom_id: symptomId, ...patch })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}
export async function updateProcedure(id: string, patch: ProcedurePatch): Promise<void> {
  const { error } = await supabase.from('treatment_procedure').update(patch).eq('id', id);
  if (error) throw error;
}
export async function deleteProcedure(id: string): Promise<void> {
  const { error } = await supabase.from('treatment_procedure').delete().eq('id', id);
  if (error) throw error;
}

// --- Шаг процедуры ---
export type StepPatch = {
  position?: number;
  role?: string | null;
  medicine_id?: string | null;
  category_id?: string | null;
  free_text?: string | null;
  instruction?: string | null;
  condition?: string | null;
  course_limit?: string | null;
  source?: string;
};
export async function addStep(familyId: string, procedureId: string, patch: StepPatch): Promise<string> {
  const { data, error } = await supabase
    .from('treatment_step')
    .insert({ family_id: familyId, procedure_id: procedureId, ...patch })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}
export async function updateStep(id: string, patch: StepPatch): Promise<void> {
  const { error } = await supabase.from('treatment_step').update(patch).eq('id', id);
  if (error) throw error;
}
export async function deleteStep(id: string): Promise<void> {
  const { error } = await supabase.from('treatment_step').delete().eq('id', id);
  if (error) throw error;
}

// --- Отдельный приём ---
export type IntakePatch = {
  state_id?: string | null;
  medicine_id?: string | null;
  category_id?: string | null;
  free_text?: string | null;
  dose?: string | null;
  schedule_text?: string | null;
  slots?: string | null;
  method?: string | null;
  course_limit?: string | null;
  source?: string;
  sort_order?: number;
};
export async function addIntake(familyId: string, symptomId: string, patch: IntakePatch): Promise<string> {
  const { data, error } = await supabase
    .from('treatment_intake')
    .insert({ family_id: familyId, symptom_id: symptomId, ...patch })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}
export async function updateIntake(id: string, patch: IntakePatch): Promise<void> {
  const { error } = await supabase.from('treatment_intake').update(patch).eq('id', id);
  if (error) throw error;
}
export async function deleteIntake(id: string): Promise<void> {
  const { error } = await supabase.from('treatment_intake').delete().eq('id', id);
  if (error) throw error;
}

// Завести лечение носа по нашему образцу (из сбора «Простуда»).
// Лекарства подбираются по названию из аптечки; не найденные — вписываются текстом.
// Идемпотентно: если у «Нос» уже есть лечение — не трогаем (skipped=true).
export type SeedNoseResult = {
  skipped: boolean;
  procedures: number;
  steps: number;
  intakes: number;
  linked: number;   // шагов/приёмов, где лекарство нашлось в аптечке
  text: number;     // где лекарство вписано текстом (нет в аптечке)
};
export async function seedNoseTreatment(familyId: string): Promise<SeedNoseResult> {
  const syms = await listSymptoms(familyId);
  const nose = syms.find((x) => x.name.trim().toLowerCase() === 'нос');
  if (!nose) throw new Error('Не найден симптом «Нос». Заведи базовые симптомы на экране «Симптомы».');

  const existing = await loadTreatment(familyId, nose.id);
  if (existing.procedures.length || existing.intakes.length) {
    return { skipped: true, procedures: 0, steps: 0, intakes: 0, linked: 0, text: 0 };
  }

  const meds = await listMedicines(familyId);
  const cats = await listCategories(familyId);
  const washCat = cats.find((c) => c.name.toLowerCase().includes('промыв'));

  let linked = 0;
  let text = 0;
  const findMed = (name: string) => {
    const q = name.trim().toLowerCase();
    return meds.find((m) => m.name.trim().toLowerCase() === q)
      || meds.find((m) => m.name.trim().toLowerCase().includes(q))
      || meds.find((m) => q.includes(m.name.trim().toLowerCase()));
  };
  const medSubj = (name: string) => {
    const m = findMed(name);
    if (m) { linked++; return { medicine_id: m.id, category_id: null, free_text: null }; }
    text++; return { medicine_id: null, category_id: null, free_text: name };
  };
  const washSubj = () => (washCat
    ? { medicine_id: null, category_id: washCat.id, free_text: null }
    : { medicine_id: null, category_id: null, free_text: 'промывка (Аквалор/Аквамарис/Аквазивин)' });

  let steps = 0;
  const mkStep = async (procId: string, pos: number, patch: StepPatch) => {
    await addStep(familyId, procId, { position: pos, ...patch });
    steps++;
  };

  // Процедура 1 — Промывка · 5–6 раз в день
  const p1 = await addProcedure(familyId, nose.id, {
    name: 'Промывка',
    schedule_text: '5–6 раз в день',
    goal: 'убрать заложенность, не дать инфекции разойтись',
    check_text: 'нос дышит, заложенности нет',
    source: 'home',
    sort_order: 0,
  });
  await mkStep(p1, 0, { role: 'промыть', ...washSubj(), instruction: 'несколько впрысков → подождать ≥1 мин → высморкать', source: 'home' });
  await mkStep(p1, 1, { role: 'закапать', ...medSubj('Виброцил'), instruction: 'подождать 1–2 мин → высморкать', source: 'home' });
  await mkStep(p1, 2, { role: 'промыть', ...washSubj(), instruction: 'высморкать', source: 'home' });
  await mkStep(p1, 3, { role: 'закапать', ...medSubj('Сиалор'), instruction: 'подождать ~5 мин', source: 'home' });
  await mkStep(p1, 4, { role: 'промыть', ...washSubj(), instruction: 'промыть до чистоты', source: 'home' });

  // Процедура 2 — Лечение · 3–4 раза в день (на чистый нос)
  const p2 = await addProcedure(familyId, nose.id, {
    name: 'Лечение',
    schedule_text: '3–4 раза в день',
    goal: 'на чистый нос',
    source: 'home',
    sort_order: 1,
  });
  await mkStep(p2, 0, { role: 'промыть', ...washSubj(), source: 'home' });
  await mkStep(p2, 1, { role: 'закапать', ...medSubj('Називин'), instruction: 'подождать 1–2 мин', course_limit: '≤7 дней', source: 'home' });
  await mkStep(p2, 2, { role: 'промыть', ...washSubj(), condition: 'если нужно', instruction: 'Аквалором', source: 'home' });
  await mkStep(p2, 3, { role: 'закапать', ...medSubj('Полидекса'), condition: 'при бактериальном', instruction: 'Тобрадекс — по отдельному назначению врача, если Полидекса не помогает (не взаимозаменяемы)', source: 'doctor' });

  // Отдельные приёмы
  let intakes = 0;
  const mkIntake = async (patch: IntakePatch, order: number) => {
    await addIntake(familyId, nose.id, { ...patch, sort_order: order });
    intakes++;
  };
  await mkIntake({ ...medSubj('Зиртек'), dose: '10 капель', slots: 'morning', source: 'home' }, 0);
  await mkIntake({ ...medSubj('Сингуляр'), dose: '4 мг', slots: 'evening', method: 'рассасывать', source: 'doctor' }, 1);
  await mkIntake({ ...medSubj('Синупрет'), schedule_text: '3 раза в день', source: 'home' }, 2);
  await mkIntake({ ...medSubj('Назонекс'), schedule_text: '1 раз', slots: 'night', method: 'на чистый нос', source: 'doctor' }, 3);

  return { skipped: false, procedures: 2, steps, intakes, linked, text };
}

// Типовое лечение простуды для основных симптомов (домашний опыт/по назначению).
// Идемпотентно: симптом с уже заведённым лечением пропускается.
export type SeedColdResult = { category: boolean; done: string[]; skipped: string[]; missing: string[] };
export async function seedColdTreatments(familyId: string): Promise<SeedColdResult> {
  const syms = await listSymptoms(familyId);
  const meds = await listMedicines(familyId);
  const cats = await listCategories(familyId);
  const bySym = (name: string) => syms.find((x) => x.name.trim().toLowerCase() === name);
  const findMed = (name: string) => {
    const q = name.trim().toLowerCase();
    return meds.find((m) => m.name.trim().toLowerCase() === q)
      || meds.find((m) => m.name.trim().toLowerCase().includes(q))
      || meds.find((m) => q.length >= 4 && q.includes(m.name.trim().toLowerCase()));
  };
  const medSubj = (name: string) => {
    const m = findMed(name);
    return m ? { medicine_id: m.id, category_id: null, free_text: null } : { medicine_id: null, category_id: null, free_text: name };
  };
  const txt = (t: string) => ({ medicine_id: null, category_id: null, free_text: t });

  // Категория «Противовирусное»
  let catMade = false;
  let antiviral = cats.find((c) => c.name.trim().toLowerCase().includes('противовир'));
  if (!antiviral) { try { antiviral = await addCategory(familyId, 'Противовирусное'); catMade = true; } catch { /* мягко */ } }
  const antiviralSubj = () => (antiviral ? { medicine_id: null, category_id: antiviral.id, free_text: null } : txt('противовирусное'));

  const done: string[] = [];
  const skipped: string[] = [];
  const missing = new Set<string>();
  const need = (name: string) => { if (!findMed(name)) missing.add(name); };

  const hasTreatment = async (symId: string) => {
    const c = await loadTreatment(familyId, symId);
    return c.procedures.length > 0 || c.intakes.length > 0;
  };

  // ---- ГОРЛО ----
  const gorlo = bySym('горло');
  if (gorlo) {
    if (await hasTreatment(gorlo.id)) skipped.push('Горло');
    else {
      ['Фурацилин', 'Мирамистин', 'Кетопрофен', 'ЛОР-ангин', 'Люголь'].forEach(need);
      const p0 = await addProcedure(familyId, gorlo.id, { name: 'Профилактика · полоскание/орошение', source: 'home', sort_order: 0 });
      await addStep(familyId, p0, { position: 0, role: 'полоскание', ...medSubj('Фурацилин'), source: 'home' });
      await addStep(familyId, p0, { position: 1, role: 'орошение', ...medSubj('Мирамистин'), instruction: 'или аналог', source: 'home' });
      const p1 = await addProcedure(familyId, gorlo.id, { name: 'При першении и покраснении', source: 'home', sort_order: 1 });
      await addStep(familyId, p1, { position: 0, ...medSubj('Кетопрофен'), source: 'home' });
      await addStep(familyId, p1, { position: 1, ...medSubj('ЛОР-ангин'), source: 'home' });
      const p2 = await addProcedure(familyId, gorlo.id, { name: 'При сильной боли', source: 'home', sort_order: 2 });
      await addStep(familyId, p2, { position: 0, ...medSubj('Кетопрофен'), source: 'home' });
      await addStep(familyId, p2, { position: 1, ...medSubj('Люголь'), source: 'home' });
      await addRedflag(familyId, gorlo.id, { kind: 'free', who: 'all', text: 'Боль не спадает в течение дня.', sort_order: 0 });
      await addRedflag(familyId, gorlo.id, { kind: 'free', who: 'all', text: 'При сильной боли, если ещё есть кашель, сильная заложенность или температура выше 37.7.', sort_order: 1 });
      done.push('Горло');
    }
  }

  // ---- ТЕМПЕРАТУРА ----
  const temp = bySym('температура');
  if (temp) {
    if (await hasTreatment(temp.id)) skipped.push('Температура');
    else {
      need('Нурофен бэби');
      const p0 = await addProcedure(familyId, temp.id, { name: 'Невысокая', goal: 'наблюдение', source: 'home', sort_order: 0 });
      await addStep(familyId, p0, { position: 0, ...txt('наблюдение, обильное питьё, сон'), source: 'home' });
      const p1 = await addProcedure(familyId, temp.id, { name: 'Высокая', source: 'home', sort_order: 1 });
      await addStep(familyId, p1, { position: 0, ...medSubj('Нурофен бэби'), instruction: '5–10 мл', source: 'home' });
      await addRedflag(familyId, temp.id, { kind: 'threshold', value_op: '>', value_num: 38, who: 'all', text: 'Вызвать врача.', sort_order: 0 });
      await addRedflag(familyId, temp.id, { kind: 'threshold', value_op: '>', value_num: 39.5, who: 'all', text: 'Скорая.', sort_order: 1 });
      done.push('Температура');
    }
  }

  // ---- КАШЕЛЬ ----
  const kashel = bySym('кашель');
  if (kashel) {
    if (await hasTreatment(kashel.id)) skipped.push('Кашель');
    else {
      ['Стоптусин Амбробене', 'Флюдитек', 'Сингуляр', 'Лизобакт'].forEach(need);
      const p0 = await addProcedure(familyId, kashel.id, { name: 'Сухой', source: 'home', sort_order: 0 });
      await addStep(familyId, p0, { position: 0, ...medSubj('Стоптусин Амбробене'), instruction: '14 капель 3 раза в день', source: 'home' });
      const p1 = await addProcedure(familyId, kashel.id, { name: 'Влажный', source: 'home', sort_order: 1 });
      await addStep(familyId, p1, { position: 0, ...medSubj('Флюдитек'), source: 'home' });
      const p2 = await addProcedure(familyId, kashel.id, { name: 'Ингаляции', source: 'doctor', sort_order: 2 });
      await addStep(familyId, p2, { position: 0, role: 'ингаляция', ...txt('физраствор'), source: 'home' });
      await addStep(familyId, p2, { position: 1, role: 'ингаляция', ...txt('Пульмикорт 0,25 + Беродуал 7 капель + физраствор 2 мл'), source: 'doctor' });
      await addIntake(familyId, kashel.id, { ...medSubj('Зиртек'), dose: '10 капель', slots: 'morning', source: 'home', sort_order: 0 });
      await addIntake(familyId, kashel.id, { ...medSubj('Сингуляр'), dose: '1 таб', slots: 'evening', source: 'home', sort_order: 1 });
      await addIntake(familyId, kashel.id, { ...antiviralSubj(), schedule_text: 'противовирусное', source: 'home', sort_order: 2 });
      await addIntake(familyId, kashel.id, { ...medSubj('Лизобакт'), method: 'рассасывать', source: 'home', sort_order: 3 });
      await addRedflag(familyId, kashel.id, { kind: 'free', who: 'all', text: 'Кашель дольше 1–2 недель, одышка или свист, с температурой больше 3 дней, прожилки крови.', sort_order: 0 });
      done.push('Кашель');
    }
  }

  // ---- САМОЧУВСТВИЕ ----
  const samo = bySym('самочувствие');
  if (samo) {
    if (await hasTreatment(samo.id)) skipped.push('Самочувствие');
    else {
      ['витамин С', 'витамин Д'].forEach(need);
      const p0 = await addProcedure(familyId, samo.id, { name: 'Для иммунитета (начало болезни)', source: 'home', sort_order: 0 });
      await addStep(familyId, p0, { position: 0, ...medSubj('витамин С'), source: 'home' });
      await addStep(familyId, p0, { position: 1, ...medSubj('витамин Д'), source: 'home' });
      await addStep(familyId, p0, { position: 2, ...antiviralSubj(), source: 'home' });
      await addStep(familyId, p0, { position: 3, ...txt('тёплая вода, покой'), source: 'home' });
      await addStep(familyId, p0, { position: 4, role: 'наблюдение', ...txt('куда пойдёт — простуда или ЖКТ'), source: 'home' });
      await addRedflag(familyId, samo.id, { kind: 'no_improvement', days: 2, who: 'all', text: 'За 2 дня нет изменений — показаться врачу.', sort_order: 0 });
      await addRedflag(familyId, samo.id, { kind: 'free', who: 'all', text: 'Если стало хуже и пошла простуда — лечим простуду, затем к врачу.', sort_order: 1 });
      done.push('Самочувствие');
    }
  }

  // ---- САТУРАЦИЯ ----
  const sat = bySym('сатурация');
  if (sat) {
    if (await hasTreatment(sat.id)) skipped.push('Сатурация');
    else {
      ['Пульмикорт', 'Беродуал', 'физраствор'].forEach(need);
      const p0 = await addProcedure(familyId, sat.id, { name: 'Значительное снижение', schedule_text: 'разово, повтор через 6 часов', source: 'doctor', sort_order: 0 });
      await addStep(familyId, p0, { position: 0, role: 'ингаляция', ...txt('Пульмикорт 0,5 (2 мг) полный + Беродуал 10 капель + физраствор 2 мл'), source: 'doctor' });
      const p1 = await addProcedure(familyId, sat.id, { name: 'Небольшое снижение (до 91)', schedule_text: 'каждые 12 часов', source: 'doctor', sort_order: 1 });
      await addStep(familyId, p1, { position: 0, role: 'ингаляция', ...txt('Пульмикорт 0,5 — 1 мл + Беродуал 10 капель + физраствор 2 мл'), source: 'doctor' });
      await addRedflag(familyId, sat.id, { kind: 'threshold', value_op: '<', value_num: 90, who: 'all', text: 'Скорая, если после ингаляции лучше не становится.', sort_order: 0 });
      await addRedflag(familyId, sat.id, { kind: 'free', who: 'all', text: 'Одышка — скорая.', sort_order: 1 });
      done.push('Сатурация');
    }
  }

  return { category: catMade, done, skipped, missing: Array.from(missing) };
}

// ---------- Когда к врачу (поводы на симптоме) ----------

const REDFLAG_COLS = 'id, symptom_id, kind, value_op, value_num, days, state_id, appears_symptom_id, who, text, sort_order, state:state_id(name), appears_symptom:appears_symptom_id(name)';

export async function listRedflags(familyId: string, symptomId: string): Promise<SymptomRedflag[]> {
  const { data, error } = await supabase
    .from('symptom_redflag')
    .select(REDFLAG_COLS)
    .eq('family_id', familyId)
    .eq('symptom_id', symptomId)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as unknown as SymptomRedflag[];
}

export type RedflagPatch = {
  kind?: string;
  value_op?: string | null;
  value_num?: number | null;
  days?: number | null;
  state_id?: string | null;
  appears_symptom_id?: string | null;
  who?: string;
  text?: string | null;
  sort_order?: number;
};
export async function addRedflag(familyId: string, symptomId: string, patch: RedflagPatch): Promise<string> {
  const { data, error } = await supabase
    .from('symptom_redflag')
    .insert({ family_id: familyId, symptom_id: symptomId, ...patch })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}
export async function updateRedflag(id: string, patch: RedflagPatch): Promise<void> {
  const { error } = await supabase.from('symptom_redflag').update(patch).eq('id', id);
  if (error) throw error;
}
export async function deleteRedflag(id: string): Promise<void> {
  const { error } = await supabase.from('symptom_redflag').delete().eq('id', id);
  if (error) throw error;
}
