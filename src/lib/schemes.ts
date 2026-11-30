import { supabase } from './supabase';
import type { Scheme, SchemeBranch, SchemeAction, SchemeRedflag } from '../types';

// Слой данных для схем-протоколов (модель v0.14): таблица scheme + ветки,
// действия, условия к врачу. Это отдельно от старой плоской модели
// (standard_scheme + scheme_item), которая уходит.

// ---------- Scheme ----------

export async function listSchemesV2(familyId: string): Promise<Scheme[]> {
  const { data, error } = await supabase
    .from('scheme')
    .select('id, person_id, name, audience_scope')
    .eq('family_id', familyId)
    .order('created_at');
  if (error) throw error;
  const rows = (data ?? []) as Scheme[];
  await attachSchemePersons(familyId, rows);
  return rows;
}

// Прикрепить конкретных людей схемы отдельными запросами (без embed).
async function attachSchemePersons(familyId: string, schemes: Scheme[]): Promise<void> {
  if (schemes.length === 0) return;
  const [linksRes, pplRes] = await Promise.all([
    supabase.from('scheme_person').select('scheme_id, person_id').eq('family_id', familyId),
    supabase.from('person').select('id, name').eq('family_id', familyId),
  ]);
  if (linksRes.error) throw linksRes.error;
  if (pplRes.error) throw pplRes.error;
  const byId = new Map<string, { id: string; name: string }>(
    (pplRes.data ?? []).map((p: any) => [p.id as string, { id: p.id as string, name: p.name as string }]),
  );
  const bySch = new Map<string, { id: string; name: string }[]>();
  for (const l of (linksRes.data ?? []) as any[]) {
    const p = byId.get(l.person_id);
    if (!p) continue;
    if (!bySch.has(l.scheme_id)) bySch.set(l.scheme_id, []);
    bySch.get(l.scheme_id)!.push(p);
  }
  for (const sc of schemes) sc.persons = bySch.get(sc.id) ?? [];
}

export async function createSchemeV2(
  familyId: string,
  name: string,
  scope: string,
  personIds: string[],
): Promise<Scheme> {
  const { data, error } = await supabase
    .from('scheme')
    .insert({ family_id: familyId, name, audience_scope: scope, person_id: null })
    .select('id, person_id, name, audience_scope')
    .single();
  if (error) throw error;
  const scheme = data as Scheme;
  if (scope === 'personal' && personIds.length) {
    await setSchemePersons(familyId, scheme.id, personIds);
  }
  return scheme;
}

export async function setSchemePersons(familyId: string, schemeId: string, personIds: string[]): Promise<void> {
  const { error: eDel } = await supabase.from('scheme_person').delete().eq('scheme_id', schemeId);
  if (eDel) throw eDel;
  if (personIds.length) {
    const rows = personIds.map((pid) => ({ family_id: familyId, scheme_id: schemeId, person_id: pid }));
    const { error } = await supabase.from('scheme_person').insert(rows);
    if (error) throw error;
  }
}

export async function renameSchemeV2(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('scheme').update({ name }).eq('id', id);
  if (error) throw error;
}

export async function deleteSchemeV2(id: string): Promise<void> {
  const { error } = await supabase.from('scheme').delete().eq('id', id);
  if (error) throw error;
}

// ---------- Симптомы схемы ----------

export async function listSchemeSymptomIds(schemeId: string): Promise<string[]> {
  const { data, error } = await supabase.from('scheme_symptom').select('symptom_id').eq('scheme_id', schemeId);
  if (error) throw error;
  return ((data ?? []) as { symptom_id: string }[]).map((r) => r.symptom_id);
}

export async function setSchemeSymptoms(familyId: string, schemeId: string, symptomIds: string[]): Promise<void> {
  const { error: eDel } = await supabase.from('scheme_symptom').delete().eq('scheme_id', schemeId);
  if (eDel) throw eDel;
  if (symptomIds.length) {
    const rows = symptomIds.map((sid) => ({ family_id: familyId, scheme_id: schemeId, symptom_id: sid }));
    const { error } = await supabase.from('scheme_symptom').insert(rows);
    if (error) throw error;
  }
}

// ---------- Ветки ----------

export type BranchInput = {
  symptomId: string | null;
  stateId: string | null;
  valueOp: string | null;
  valueNum: number | null;
  title: string | null;
  sortOrder: number;
};

export async function listBranches(schemeId: string): Promise<SchemeBranch[]> {
  const { data, error } = await supabase
    .from('scheme_branch')
    .select('id, scheme_id, symptom_id, state_id, value_op, value_num, title, sort_order')
    .eq('scheme_id', schemeId)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as SchemeBranch[];
}

export async function addBranch(familyId: string, schemeId: string, b: BranchInput): Promise<SchemeBranch> {
  const { data, error } = await supabase
    .from('scheme_branch')
    .insert({
      family_id: familyId,
      scheme_id: schemeId,
      symptom_id: b.symptomId,
      state_id: b.stateId,
      value_op: b.valueOp,
      value_num: b.valueNum,
      title: b.title,
      sort_order: b.sortOrder,
    })
    .select('id, scheme_id, symptom_id, state_id, value_op, value_num, title, sort_order')
    .single();
  if (error) throw error;
  return data as SchemeBranch;
}

export async function deleteBranch(id: string): Promise<void> {
  const { error } = await supabase.from('scheme_branch').delete().eq('id', id);
  if (error) throw error;
}

// ---------- Действия ветки ----------

export type ActionInput = {
  text: string | null;
  medicineId: string | null;
  detail: string | null;
  slots: string | null;
  sortOrder: number;
};

// Все действия нескольких веток одним запросом (без reverse-embed — по branch_id).
export async function listActionsByBranchIds(branchIds: string[]): Promise<SchemeAction[]> {
  if (branchIds.length === 0) return [];
  const { data, error } = await supabase
    .from('scheme_action')
    .select('id, branch_id, sort_order, text, medicine_id, detail, slots, medicine:medicine_id(name)')
    .in('branch_id', branchIds)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as unknown as SchemeAction[];
}

export async function addAction(familyId: string, branchId: string, a: ActionInput): Promise<void> {
  const { error } = await supabase.from('scheme_action').insert({
    family_id: familyId,
    branch_id: branchId,
    text: a.text,
    medicine_id: a.medicineId,
    detail: a.detail,
    slots: a.slots,
    sort_order: a.sortOrder,
  });
  if (error) throw error;
}

export async function deleteAction(id: string): Promise<void> {
  const { error } = await supabase.from('scheme_action').delete().eq('id', id);
  if (error) throw error;
}

// ---------- Условия к врачу (red-flags) ----------

export type RedflagInput = {
  symptomId: string | null;
  ruleKind: string;
  valueOp: string | null;
  valueNum: number | null;
  stateId: string | null;
  days: number | null;
  text: string | null;
  sortOrder: number;
};

export async function listRedflags(schemeId: string): Promise<SchemeRedflag[]> {
  const { data, error } = await supabase
    .from('scheme_redflag')
    .select('id, scheme_id, symptom_id, rule_kind, value_op, value_num, state_id, days, text, sort_order')
    .eq('scheme_id', schemeId)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as SchemeRedflag[];
}

export async function addRedflag(familyId: string, schemeId: string, r: RedflagInput): Promise<void> {
  const { error } = await supabase.from('scheme_redflag').insert({
    family_id: familyId,
    scheme_id: schemeId,
    symptom_id: r.symptomId,
    rule_kind: r.ruleKind,
    value_op: r.valueOp,
    value_num: r.valueNum,
    state_id: r.stateId,
    days: r.days,
    text: r.text,
    sort_order: r.sortOrder,
  });
  if (error) throw error;
}

export async function deleteRedflag(id: string): Promise<void> {
  const { error } = await supabase.from('scheme_redflag').delete().eq('id', id);
  if (error) throw error;
}

// ---------- Чтение схемы целиком (для карточки/сводки) ----------

export type BranchWithActions = SchemeBranch & { actions: SchemeAction[] };
export type SchemeContent = {
  symptomIds: string[];
  branches: BranchWithActions[];
  redflags: SchemeRedflag[];
};

export async function loadSchemeContent(schemeId: string): Promise<SchemeContent> {
  const branches = await listBranches(schemeId);
  const actions = await listActionsByBranchIds(branches.map((b) => b.id));
  const byBranch = new Map<string, SchemeAction[]>();
  for (const a of actions) {
    if (!byBranch.has(a.branch_id)) byBranch.set(a.branch_id, []);
    byBranch.get(a.branch_id)!.push(a);
  }
  const withActions: BranchWithActions[] = branches.map((b) => ({ ...b, actions: byBranch.get(b.id) ?? [] }));
  const [symptomIds, redflags] = await Promise.all([listSchemeSymptomIds(schemeId), listRedflags(schemeId)]);
  return { symptomIds, branches: withActions, redflags };
}
