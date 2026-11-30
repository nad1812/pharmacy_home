import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import type { Person, Symptom, SymptomState, Medicine, Slot, ValueOp, RedflagKind } from '../types';
import { SLOT_OPTIONS, VALUE_OPS, REDFLAG_KIND_OPTIONS, SCHEME_SCOPE_OPTIONS, audienceScopeLabel } from '../types';
import { listFamilyMembers, listSymptoms, listSymptomStates, listMedicines, addSymptom, listSymptomCategories } from '../lib/db';
import { createSchemeV2, setSchemeSymptoms, addBranch, addAction, addRedflag } from '../lib/schemes';
import { s, colors } from '../theme';
import { notify } from '../lib/ui';

const shadow = {
  shadowColor: '#1f3c30',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
};

const uid = () => Math.random().toString(36).slice(2);

type DraftAction = { key: string; text: string; medicineId: string | null; detail: string; slots: Slot[] };
type DraftBranch = {
  key: string;
  symptomId: string | null;
  stateId: string | null;
  valueOp: ValueOp;
  valueNum: string;
  valueMode: 'band' | 'number';
  title: string;
  actions: DraftAction[];
  medShowAll: boolean;
  medQuery: string;
};
type DraftRedflag = {
  key: string;
  symptomId: string | null;
  ruleKind: RedflagKind;
  valueOp: ValueOp;
  valueNum: string;
  stateId: string | null;
  days: string;
  text: string;
};

function numOrNull(v: string): number | null {
  const t = (v ?? '').trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isNaN(n) ? null : n;
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 }}>
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>{n}</Text>
        </View>
        <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

export default function SchemeWizardScreen({
  me, onClose,
}: {
  me: Person;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [members, setMembers] = useState<Person[]>([]);
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [statesBySym, setStatesBySym] = useState<Record<string, SymptomState[]>>({});
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [symCatMap, setSymCatMap] = useState<Record<string, Set<string>>>({});

  const [name, setName] = useState('');
  const [scope, setScope] = useState<'all' | 'adults' | 'children' | 'personal'>('all');
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [newSymName, setNewSymName] = useState('');
  const [branches, setBranches] = useState<DraftBranch[]>([]);
  const [redflags, setRedflags] = useState<DraftRedflag[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [mem, syms, states, meds, symCats] = await Promise.all([
        listFamilyMembers(me.family_id),
        listSymptoms(me.family_id),
        listSymptomStates(me.family_id),
        listMedicines(me.family_id),
        listSymptomCategories(me.family_id),
      ]);
      setMembers(mem);
      setSymptoms(syms);
      setMedicines(meds);
      const by: Record<string, SymptomState[]> = {};
      for (const st of states) {
        if (!by[st.symptom_id]) by[st.symptom_id] = [];
        by[st.symptom_id].push(st);
      }
      setStatesBySym(by);
      const scm: Record<string, Set<string>> = {};
      for (const l of symCats) {
        if (!scm[l.symptom_id]) scm[l.symptom_id] = new Set();
        scm[l.symptom_id].add(l.category_id);
      }
      setSymCatMap(scm);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => { load(); }, [load]);

  const symById = new Map(symptoms.map((x) => [x.id, x] as const));

  function medsForBranch(b: DraftBranch): Medicine[] {
    let list = medicines;
    const catSet = b.symptomId ? symCatMap[b.symptomId] : undefined;
    if (!b.medShowAll && catSet && catSet.size) {
      list = list.filter((m) => (m.categories ?? []).some((c) => catSet.has(c.id)));
    }
    const q = b.medQuery.trim().toLowerCase();
    if (q) list = list.filter((m) => m.name.toLowerCase().includes(q));
    return list;
  }

  function togglePick(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  async function addNewSymptom() {
    const nm = newSymName.trim();
    if (!nm) return;
    try {
      const existing = symptoms.find((x) => x.name.toLowerCase() === nm.toLowerCase());
      const sym = existing ?? (await addSymptom(me.family_id, nm, 'state'));
      setNewSymName('');
      await load();
      setPicked((p) => (p.includes(sym.id) ? p : [...p, sym.id]));
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  // --- ветки ---
  function addBranchDraft() {
    setBranches((bs) => [
      ...bs,
      { key: uid(), symptomId: picked[0] ?? null, stateId: null, valueOp: '>', valueNum: '', valueMode: 'band', title: '', actions: [], medShowAll: false, medQuery: '' },
    ]);
  }
  function updateBranch(key: string, patch: Partial<DraftBranch>) {
    setBranches((bs) => bs.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  }
  function removeBranch(key: string) {
    setBranches((bs) => bs.filter((b) => b.key !== key));
  }
  function addActionDraft(bKey: string) {
    setBranches((bs) => bs.map((b) => (b.key === bKey
      ? { ...b, actions: [...b.actions, { key: uid(), text: '', medicineId: null, detail: '', slots: [] }] }
      : b)));
  }
  function updateAction(bKey: string, aKey: string, patch: Partial<DraftAction>) {
    setBranches((bs) => bs.map((b) => (b.key === bKey
      ? { ...b, actions: b.actions.map((a) => (a.key === aKey ? { ...a, ...patch } : a)) }
      : b)));
  }
  function removeAction(bKey: string, aKey: string) {
    setBranches((bs) => bs.map((b) => (b.key === bKey ? { ...b, actions: b.actions.filter((a) => a.key !== aKey) } : b)));
  }
  function toggleActionSlot(bKey: string, aKey: string, slot: Slot) {
    setBranches((bs) => bs.map((b) => (b.key === bKey
      ? { ...b, actions: b.actions.map((a) => (a.key === aKey
        ? { ...a, slots: a.slots.includes(slot) ? a.slots.filter((x) => x !== slot) : [...a.slots, slot] }
        : a)) }
      : b)));
  }

  // --- условия к врачу ---
  function addRedflagDraft() {
    setRedflags((rs) => [
      ...rs,
      { key: uid(), symptomId: picked[0] ?? null, ruleKind: 'threshold', valueOp: '>', valueNum: '', stateId: null, days: '', text: '' },
    ]);
  }
  function updateRedflag(key: string, patch: Partial<DraftRedflag>) {
    setRedflags((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }
  function removeRedflag(key: string) {
    setRedflags((rs) => rs.filter((r) => r.key !== key));
  }

  async function save() {
    if (!name.trim()) { setErr('Впиши название схемы.'); return; }
    if (scope === 'personal' && personIds.length === 0) { setErr('Выбери хотя бы одного человека или смени область.'); return; }
    setErr(null);
    setSaving(true);
    try {
      const scheme = await createSchemeV2(me.family_id, name.trim(), scope, scope === 'personal' ? personIds : []);
      if (picked.length) await setSchemeSymptoms(me.family_id, scheme.id, picked);

      let bi = 0;
      for (const b of branches) {
        const hasContent = b.symptomId || b.title.trim() || b.actions.length;
        if (!hasContent) continue;
        const sym = b.symptomId ? symById.get(b.symptomId) : null;
        const isValue = (sym?.kind ?? 'state') === 'value';
        const useNumber = isValue && b.valueMode === 'number';
        const branch = await addBranch(me.family_id, scheme.id, {
          symptomId: b.symptomId,
          stateId: useNumber ? null : b.stateId,
          valueOp: useNumber ? b.valueOp : null,
          valueNum: useNumber ? numOrNull(b.valueNum) : null,
          title: b.title.trim() || null,
          sortOrder: bi,
        });
        bi += 1;
        let ai = 0;
        for (const a of b.actions) {
          if (!a.text.trim() && !a.medicineId && !a.detail.trim()) continue;
          await addAction(me.family_id, branch.id, {
            text: a.text.trim() || null,
            medicineId: a.medicineId,
            detail: a.detail.trim() || null,
            slots: a.slots.length ? a.slots.join(',') : null,
            sortOrder: ai,
          });
          ai += 1;
        }
      }

      let ri = 0;
      for (const r of redflags) {
        if (!r.symptomId && !r.text.trim()) continue;
        await addRedflag(me.family_id, scheme.id, {
          symptomId: r.symptomId,
          ruleKind: r.ruleKind,
          valueOp: r.ruleKind === 'threshold' ? r.valueOp : null,
          valueNum: r.ruleKind === 'threshold' ? numOrNull(r.valueNum) : null,
          stateId: r.ruleKind === 'state' ? r.stateId : null,
          days: r.ruleKind === 'duration' ? numOrNull(r.days) : null,
          text: r.text.trim() || null,
          sortOrder: ri,
        });
        ri += 1;
      }

      notify('Готово', 'Схема сохранена.');
      onClose();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
      notify('Ошибка', e?.message ?? String(e));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <View style={[s.screen, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator />
      </View>
    );
  }

  const pickedSyms = picked.map((id) => symById.get(id)).filter(Boolean) as Symptom[];

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
        <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>Новая схема</Text>
        <Pressable onPress={onClose} style={{ padding: 6 }}>
          <Text style={{ color: colors.muted }}>закрыть</Text>
        </Pressable>
      </View>
      <Text style={[s.muted, { marginBottom: 4 }]}>
        Схема — это набор правил «что обычно делаем», по состоянию симптомов. Не диагноз и не назначение врача.
      </Text>
      {err ? <Text style={{ color: colors.danger, marginTop: 6 }}>{err}</Text> : null}

      {/* 1. Название и для кого */}
      <Section n={1} title="Название и для кого">
        <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Название (например, «Простуда»)" />
        <View style={s.row}>
          {SCHEME_SCOPE_OPTIONS.map((o) => (
            <Pressable key={o.key} onPress={() => setScope(o.key)} style={[s.chip, scope === o.key && s.chipActive]}>
              <Text style={{ color: scope === o.key ? '#fff' : colors.text }}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
        {scope === 'personal' ? (
          <View style={{ marginTop: 6 }}>
            <Text style={[s.muted, { marginBottom: 6 }]}>Кто именно (можно несколько):</Text>
            <View style={s.row}>
              {members.map((p) => {
                const on = personIds.includes(p.id);
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => setPersonIds((xs) => (on ? xs.filter((x) => x !== p.id) : [...xs, p.id]))}
                    style={[s.chip, on && s.chipActive]}
                  >
                    <Text style={{ color: on ? '#fff' : colors.text }}>{p.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </Section>

      {/* 2. Симптомы */}
      <Section n={2} title="Симптомы болезни">
        <Text style={[s.muted, { marginBottom: 8 }]}>Отметь, какие симптомы бывают при этой болезни. Состояния берутся из справочника.</Text>
        {symptoms.length === 0 ? (
          <Text style={s.muted}>Справочник симптомов пуст. Добавь ниже или на экране «Симптомы».</Text>
        ) : (
          <View style={s.row}>
            {symptoms.map((sy) => (
              <Pressable key={sy.id} onPress={() => togglePick(sy.id)} style={[s.chip, picked.includes(sy.id) && s.chipActive]}>
                <Text style={{ color: picked.includes(sy.id) ? '#fff' : colors.text }}>{sy.name}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <TextInput
            style={[s.input, { flex: 1, marginBottom: 0 }]}
            value={newSymName}
            onChangeText={setNewSymName}
            placeholder="…или новый симптом"
            onSubmitEditing={addNewSymptom}
          />
          <Pressable style={[s.btn, { justifyContent: 'center', paddingHorizontal: 16 }]} onPress={addNewSymptom}>
            <Text style={s.btnText}>＋</Text>
          </Pressable>
        </View>
      </Section>

      {/* 3. Ветки */}
      <Section n={3} title="Что делаем при состояниях">
        <Text style={[s.muted, { marginBottom: 8 }]}>
          Ветка — «если симптом в таком состоянии, то…». Внутри — шаги по порядку: действие, лекарство из аптечки, доза, когда.
        </Text>
        {pickedSyms.length === 0 ? (
          <Text style={[s.muted, { marginBottom: 8 }]}>Сначала отметь симптомы выше.</Text>
        ) : null}

        {branches.map((b) => {
          const sym = b.symptomId ? symById.get(b.symptomId) : null;
          const isValue = (sym?.kind ?? 'state') === 'value';
          const states = b.symptomId ? (statesBySym[b.symptomId] ?? []) : [];
          return (
            <View key={b.key} style={[s.card, shadow]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>Ветка</Text>
                <Pressable onPress={() => removeBranch(b.key)} style={{ padding: 4 }}>
                  <Text style={{ color: colors.danger }}>удалить</Text>
                </Pressable>
              </View>

              <Text style={[s.muted, { marginBottom: 4 }]}>При симптоме:</Text>
              <View style={s.row}>
                {pickedSyms.map((sy) => (
                  <Pressable
                    key={sy.id}
                    onPress={() => updateBranch(b.key, { symptomId: sy.id, stateId: null, valueNum: '', valueMode: 'band' })}
                    style={[s.chip, b.symptomId === sy.id && s.chipActive]}
                  >
                    <Text style={{ color: b.symptomId === sy.id ? '#fff' : colors.text }}>{sy.name}</Text>
                  </Pressable>
                ))}
              </View>

              {b.symptomId ? (
                isValue ? (
                  <View style={{ marginTop: 6 }}>
                    <View style={[s.row, { marginBottom: 4, alignItems: 'center' }]}>
                      <Text style={[s.muted, { marginRight: 6 }]}>как:</Text>
                      <Pressable onPress={() => updateBranch(b.key, { valueMode: 'band' })} style={[s.chip, b.valueMode === 'band' && s.chipActive]}>
                        <Text style={{ color: b.valueMode === 'band' ? '#fff' : colors.text, fontSize: 13 }}>диапазон</Text>
                      </Pressable>
                      <Pressable onPress={() => updateBranch(b.key, { valueMode: 'number' })} style={[s.chip, b.valueMode === 'number' && s.chipActive]}>
                        <Text style={{ color: b.valueMode === 'number' ? '#fff' : colors.text, fontSize: 13 }}>число</Text>
                      </Pressable>
                    </View>
                    {b.valueMode === 'number' ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {VALUE_OPS.map((op) => (
                          <Pressable key={op} onPress={() => updateBranch(b.key, { valueOp: op })} style={[s.chip, b.valueOp === op && s.chipActive, { paddingHorizontal: 10, marginRight: 4 }]}>
                            <Text style={{ color: b.valueOp === op ? '#fff' : colors.text }}>{op}</Text>
                          </Pressable>
                        ))}
                        <TextInput style={[s.input, { marginBottom: 0, width: 70 }]} value={b.valueNum} onChangeText={(t) => updateBranch(b.key, { valueNum: t })} keyboardType="numeric" placeholder="38" />
                      </View>
                    ) : (
                      <View style={s.row}>
                        {states.map((st) => (
                          <Pressable key={st.id} onPress={() => updateBranch(b.key, { stateId: st.id })} style={[s.chip, b.stateId === st.id && s.chipActive]}>
                            <Text style={{ color: b.stateId === st.id ? '#fff' : colors.text }}>{st.name}</Text>
                          </Pressable>
                        ))}
                        {states.length === 0 ? <Text style={s.muted}>нет диапазонов — заведи на «Симптомы»</Text> : null}
                      </View>
                    )}
                  </View>
                ) : (
                  <View style={{ marginTop: 6 }}>
                    <Text style={[s.muted, { marginBottom: 4 }]}>в состоянии:</Text>
                    <View style={s.row}>
                      <Pressable onPress={() => updateBranch(b.key, { stateId: null })} style={[s.chip, b.stateId === null && s.chipActive]}>
                        <Text style={{ color: b.stateId === null ? '#fff' : colors.text }}>любое</Text>
                      </Pressable>
                      {states.map((st) => (
                        <Pressable key={st.id} onPress={() => updateBranch(b.key, { stateId: st.id })} style={[s.chip, b.stateId === st.id && s.chipActive]}>
                          <Text style={{ color: b.stateId === st.id ? '#fff' : colors.text }}>{st.name}</Text>
                        </Pressable>
                      ))}
                      {states.length === 0 ? <Text style={s.muted}>нет состояний в справочнике</Text> : null}
                    </View>
                  </View>
                )
              ) : null}

              <TextInput
                style={[s.input, { marginTop: 8 }]}
                value={b.title}
                onChangeText={(t) => updateBranch(b.key, { title: t })}
                placeholder="подпись ветки — необязательно (напр. «нос заложен»)"
              />

              {/* Действия */}
              <Text style={[s.muted, { marginTop: 4, marginBottom: 4 }]}>Шаги по порядку:</Text>
              {medicines.length > 0 ? (
                <View style={{ marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <TextInput
                      style={[s.input, { flex: 1, marginBottom: 0 }]}
                      value={b.medQuery}
                      onChangeText={(t) => updateBranch(b.key, { medQuery: t })}
                      placeholder="поиск лекарства"
                    />
                    <Pressable onPress={() => updateBranch(b.key, { medShowAll: !b.medShowAll })} style={[s.chip, b.medShowAll && s.chipActive]}>
                      <Text style={{ color: b.medShowAll ? '#fff' : colors.text, fontSize: 13 }}>{b.medShowAll ? 'все' : 'по теме'}</Text>
                    </Pressable>
                  </View>
                  {!b.medShowAll && b.symptomId && (symCatMap[b.symptomId]?.size ?? 0) > 0 && medsForBranch(b).length === 0 ? (
                    <Text style={[s.muted, { fontSize: 12, marginTop: 2 }]}>Нет лекарств в категориях этого симптома — нажми «все» или проставь категории в аптечке.</Text>
                  ) : null}
                </View>
              ) : null}
              {b.actions.map((a, idx) => (
                <View key={a.key} style={{ borderTopWidth: 1, borderTopColor: '#eef4f1', paddingTop: 8, marginTop: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ color: colors.muted, width: 20 }}>{idx + 1}.</Text>
                    <TextInput
                      style={[s.input, { flex: 1, marginBottom: 0 }]}
                      value={a.text}
                      onChangeText={(t) => updateAction(b.key, a.key, { text: t })}
                      placeholder="действие (напр. «промыть нос»)"
                    />
                    <Pressable onPress={() => removeAction(b.key, a.key)} style={{ paddingHorizontal: 8 }}>
                      <Text style={{ color: colors.danger, fontSize: 16 }}>✕</Text>
                    </Pressable>
                  </View>
                  {medicines.length > 0 ? (
                    <View style={[s.row, { marginTop: 6 }]}>
                      <Pressable onPress={() => updateAction(b.key, a.key, { medicineId: null })} style={[s.chip, a.medicineId === null && s.chipActive]}>
                        <Text style={{ color: a.medicineId === null ? '#fff' : colors.text, fontSize: 13 }}>без лекарства</Text>
                      </Pressable>
                      {medsForBranch(b).map((m) => (
                        <Pressable key={m.id} onPress={() => updateAction(b.key, a.key, { medicineId: m.id })} style={[s.chip, a.medicineId === m.id && s.chipActive]}>
                          <Text style={{ color: a.medicineId === m.id ? '#fff' : colors.text, fontSize: 13 }}>{m.name}{m.dosage ? ` ${m.dosage}` : ''}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                    <TextInput
                      style={[s.input, { flex: 1, marginBottom: 0 }]}
                      value={a.detail}
                      onChangeText={(t) => updateAction(b.key, a.key, { detail: t })}
                      placeholder="доза/деталь (напр. «2 капли»)"
                    />
                  </View>
                  <View style={[s.row, { marginTop: 6 }]}>
                    {SLOT_OPTIONS.map((o) => (
                      <Pressable key={o.key} onPress={() => toggleActionSlot(b.key, a.key, o.key)} style={[s.chip, a.slots.includes(o.key) && s.chipActive, { paddingHorizontal: 10 }]}>
                        <Text style={{ color: a.slots.includes(o.key) ? '#fff' : colors.text, fontSize: 13 }}>{o.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ))}
              <Pressable style={[s.btnGhost, { marginTop: 8 }]} onPress={() => addActionDraft(b.key)}>
                <Text style={{ color: colors.primary, fontWeight: '600' }}>＋ Шаг</Text>
              </Pressable>
            </View>
          );
        })}

        <Pressable style={[s.btnGhost, { marginTop: 4 }]} onPress={addBranchDraft} disabled={pickedSyms.length === 0}>
          <Text style={{ color: pickedSyms.length === 0 ? colors.muted : colors.primary, fontWeight: '600' }}>＋ Добавить ветку</Text>
        </Pressable>
      </Section>

      {/* 4. Условия к врачу */}
      <Section n={4} title="Когда к врачу">
        <Text style={[s.muted, { marginBottom: 8 }]}>Мягкие напоминания «повод обратиться к врачу». Это не замена визита и не диагноз.</Text>
        {redflags.map((r) => {
          const states = r.symptomId ? (statesBySym[r.symptomId] ?? []) : [];
          return (
            <View key={r.key} style={[s.card, shadow]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>Условие</Text>
                <Pressable onPress={() => removeRedflag(r.key)} style={{ padding: 4 }}>
                  <Text style={{ color: colors.danger }}>удалить</Text>
                </Pressable>
              </View>
              <View style={s.row}>
                {REDFLAG_KIND_OPTIONS.map((o) => (
                  <Pressable key={o.key} onPress={() => updateRedflag(r.key, { ruleKind: o.key })} style={[s.chip, r.ruleKind === o.key && s.chipActive]}>
                    <Text style={{ color: r.ruleKind === o.key ? '#fff' : colors.text, fontSize: 13 }}>{o.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[s.muted, { marginTop: 6, marginBottom: 4 }]}>симптом:</Text>
              <View style={s.row}>
                {(pickedSyms.length ? pickedSyms : symptoms).map((sy) => (
                  <Pressable key={sy.id} onPress={() => updateRedflag(r.key, { symptomId: sy.id, stateId: null })} style={[s.chip, r.symptomId === sy.id && s.chipActive]}>
                    <Text style={{ color: r.symptomId === sy.id ? '#fff' : colors.text }}>{sy.name}</Text>
                  </Pressable>
                ))}
              </View>

              {r.ruleKind === 'threshold' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                  {VALUE_OPS.map((op) => (
                    <Pressable key={op} onPress={() => updateRedflag(r.key, { valueOp: op })} style={[s.chip, r.valueOp === op && s.chipActive, { paddingHorizontal: 10, marginRight: 4 }]}>
                      <Text style={{ color: r.valueOp === op ? '#fff' : colors.text }}>{op}</Text>
                    </Pressable>
                  ))}
                  <TextInput style={[s.input, { marginBottom: 0, width: 70 }]} value={r.valueNum} onChangeText={(t) => updateRedflag(r.key, { valueNum: t })} keyboardType="numeric" placeholder="38.5" />
                </View>
              ) : null}

              {r.ruleKind === 'state' ? (
                <View style={[s.row, { marginTop: 6 }]}>
                  {states.map((st) => (
                    <Pressable key={st.id} onPress={() => updateRedflag(r.key, { stateId: st.id })} style={[s.chip, r.stateId === st.id && s.chipActive]}>
                      <Text style={{ color: r.stateId === st.id ? '#fff' : colors.text }}>{st.name}</Text>
                    </Pressable>
                  ))}
                  {states.length === 0 ? <Text style={s.muted}>нет состояний у симптома</Text> : null}
                </View>
              ) : null}

              {r.ruleKind === 'duration' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                  <Text style={s.muted}>дольше</Text>
                  <TextInput style={[s.input, { marginBottom: 0, width: 70 }]} value={r.days} onChangeText={(t) => updateRedflag(r.key, { days: t })} keyboardType="numeric" placeholder="3" />
                  <Text style={s.muted}>дней</Text>
                </View>
              ) : null}

              <TextInput
                style={[s.input, { marginTop: 8 }]}
                value={r.text}
                onChangeText={(t) => updateRedflag(r.key, { text: t })}
                placeholder="что это значит (напр. «повод показаться врачу»)"
              />
            </View>
          );
        })}
        <Pressable style={[s.btnGhost, { marginTop: 4 }]} onPress={addRedflagDraft}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>＋ Добавить условие</Text>
        </Pressable>
      </Section>

      {/* 5. Сохранить */}
      <Section n={5} title="Готово">
        <Text style={[s.muted, { marginBottom: 10 }]}>
          {name.trim() ? `«${name.trim()}»` : 'Схема'} · {audienceScopeLabel(scope, members.filter((p) => personIds.includes(p.id)))} · симптомов: {picked.length} · веток: {branches.length} · условий: {redflags.length}
        </Text>
        <Pressable style={[s.btn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
          <Text style={s.btnText}>{saving ? 'Сохраняю…' : 'Сохранить схему'}</Text>
        </Pressable>
      </Section>
      <View style={{ height: 30 }} />
    </ScrollView>
  );
}
