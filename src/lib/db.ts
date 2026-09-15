import { supabase } from './supabase';
import type {
  Person, StoragePlace, PackageRow, StockState,
  Symptom, EquivalentGroup, Scheme, SchemeItem, SchemeItemStatus, SchemeItemKind, Medicine,
  MedicineAudience, MedicineSection, PackageKind, MedicineCategory, NewMedicine, ReplacementKind,
  Episode, EpisodeSymptom, FamilyOverview, Avail,
} from '../types';
import { availFromStock, availRank, schemeItemLabel, DEFAULT_CATEGORIES } from '../types';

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

export async function listPackages(familyId: string): Promise<PackageRow[]> {
  const { data, error } = await supabase
    .from('package')
    .select(
      '*, medicine:medicine_id(id, name, dosage, form, manufacturer, audience, equivalent_group_id, section, active_ingredient, purpose, usage_rules, description), storage_place:storage_place_id(*)',
    )
    .eq('family_id', familyId)
    .order('added_at', { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as any[];
  await attachCategories(familyId, rows.map((r) => r.medicine));
  return rows as unknown as PackageRow[];
}

export async function listMedicines(familyId: string): Promise<Medicine[]> {
  const { data, error } = await supabase
    .from('medicine')
    .select('id, name, dosage, form, manufacturer, audience, equivalent_group_id, section, active_ingredient')
    .eq('family_id', familyId)
    .order('name');
  if (error) throw error;
  const rows = (data ?? []) as any[];
  await attachCategories(familyId, rows);
  return rows as unknown as Medicine[];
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

export async function addCategory(familyId: string, name: string): Promise<MedicineCategory> {
  const { data, error } = await supabase
    .from('medicine_category')
    .insert({ family_id: familyId, name })
    .select('id, name, sort_order')
    .single();
  if (error) throw error;
  return data as MedicineCategory;
}

export async function renameCategory(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('medicine_category').update({ name }).eq('id', id);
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
  const rows = toAdd.map((name, i) => ({ family_id: familyId, name, sort_order: base + i }));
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

export async function createEpisode(familyId: string, personId: string): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from('episode')
    .insert({ family_id: familyId, person_id: personId, started_at: today, status: 'active' })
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

export async function listEpisodeSymptoms(episodeId: string): Promise<EpisodeSymptom[]> {
  const { data, error } = await supabase
    .from('episode_symptom')
    .select('id, symptom_id, appeared_at, disappeared_at, current_state_id, symptom:symptom_id(id, name)')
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

// ---------- Симптомы (справочник) ----------

export async function listSymptoms(familyId: string): Promise<Symptom[]> {
  const { data, error } = await supabase
    .from('symptom')
    .select('id, name')
    .eq('family_id', familyId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as Symptom[];
}

export async function addSymptom(familyId: string, name: string): Promise<Symptom> {
  const { data, error } = await supabase
    .from('symptom')
    .insert({ family_id: familyId, name })
    .select('id, name')
    .single();
  if (error) throw error;
  return data as Symptom;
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
