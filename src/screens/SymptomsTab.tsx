import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person, Symptom, SymptomState, SymptomKind, MedicineCategory } from '../types';
import { SYMPTOM_KIND_OPTIONS, bandRangeLabel } from '../types';
import {
  listSymptoms, addSymptom, updateSymptom, deleteSymptom,
  listSymptomStates, addSymptomState, deleteSymptomState, seedBaseSymptoms, seedColdTreatments,
  listCategories, listSymptomCategories, setSymptomCategories,
} from '../lib/db';
import { s, colors } from '../theme';
import { confirmAsync, notify } from '../lib/ui';
import SymptomTreatmentScreen from './SymptomTreatmentScreen';
import MedicineCardScreen from './MedicineCardScreen';

const shadow = {
  shadowColor: '#1f3c30',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
};

function parseNum(sVal: string): number | null {
  const t = (sVal ?? '').trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isNaN(n) ? null : n;
}

export default function SymptomsTab({ me }: { me: Person }) {
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [statesBySym, setStatesBySym] = useState<Record<string, SymptomState[]>>({});
  const [cats, setCats] = useState<MedicineCategory[]>([]);
  const [catLinks, setCatLinks] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<SymptomKind>('state');

  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const [stateInput, setStateInput] = useState<Record<string, string>>({});
  const [bandInput, setBandInput] = useState<Record<string, { name: string; min: string; max: string }>>({});
  const [catOpen, setCatOpen] = useState<Record<string, boolean>>({});
  const [detailSym, setDetailSym] = useState<Symptom | null>(null);
  const [medId, setMedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [syms, states, cs, links] = await Promise.all([
        listSymptoms(me.family_id),
        listSymptomStates(me.family_id),
        listCategories(me.family_id),
        listSymptomCategories(me.family_id),
      ]);
      setSymptoms(syms);
      setCats(cs);
      const by: Record<string, SymptomState[]> = {};
      for (const st of states) {
        if (!by[st.symptom_id]) by[st.symptom_id] = [];
        by[st.symptom_id].push(st);
      }
      setStatesBySym(by);
      const cl: Record<string, string[]> = {};
      for (const l of links) {
        if (!cl[l.symptom_id]) cl[l.symptom_id] = [];
        cl[l.symptom_id].push(l.category_id);
      }
      setCatLinks(cl);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => { load(); }, [load]);

  async function addSym() {
    const n = newName.trim();
    if (!n) return;
    setBusy(true);
    try {
      await addSymptom(me.family_id, n, newKind);
      setNewName('');
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function seed() {
    setBusy(true);
    try {
      const r = await seedBaseSymptoms(me.family_id);
      await load();
      const total = r.symptoms + r.states + r.links;
      notify('Готово', total ? `Добавлено: симптомов ${r.symptoms}, состояний ${r.states}, связей ${r.links}` : 'Базовые уже заведены.');
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function seedTreatments() {
    setBusy(true);
    try {
      const r = await seedColdTreatments(me.family_id);
      await load();
      const parts: string[] = [];
      if (r.done.length) parts.push(`заведено: ${r.done.join(', ')}`);
      if (r.skipped.length) parts.push(`уже были: ${r.skipped.join(', ')}`);
      if (r.category) parts.push('создана категория «Противовирусное»');
      const miss = r.missing.length ? `\n\nНет в аптечке (заведи по фото): ${r.missing.join(', ')}` : '';
      notify('Типовое лечение простуды', (parts.join('; ') || 'Нечего заводить.') + miss);
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveRename() {
    const n = editName.trim();
    if (!editId || !n) { setEditId(null); return; }
    try {
      await updateSymptom(editId, { name: n });
      setEditId(null);
      setEditName('');
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  async function setKind(sym: Symptom, kind: SymptomKind) {
    if ((sym.kind ?? 'state') === kind) return;
    try {
      await updateSymptom(sym.id, { kind });
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  async function askDeleteSym(sym: Symptom) {
    const cnt = (statesBySym[sym.id] ?? []).length;
    const ok = await confirmAsync(
      `Удалить «${sym.name}»${cnt ? ` вместе с ${cnt} состояни(ями)` : ''}?`,
      'Удалить симптом?',
    );
    if (ok) doDeleteSym(sym.id);
  }

  async function doDeleteSym(id: string) {
    try {
      await deleteSymptom(id);
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  async function addState(symId: string) {
    const nm = (stateInput[symId] ?? '').trim();
    if (!nm) return;
    const cur = statesBySym[symId] ?? [];
    try {
      await addSymptomState(me.family_id, symId, nm, cur.length);
      setStateInput((m) => ({ ...m, [symId]: '' }));
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  async function removeState(id: string) {
    try {
      await deleteSymptomState(id);
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  function updBand(symId: string, patch: Partial<{ name: string; min: string; max: string }>) {
    setBandInput((m) => {
      const cur = m[symId] ?? { name: '', min: '', max: '' };
      return { ...m, [symId]: { ...cur, ...patch } };
    });
  }
  async function addBand(symId: string) {
    const b = bandInput[symId];
    if (!b || !b.name.trim()) return;
    const cur = statesBySym[symId] ?? [];
    try {
      await addSymptomState(me.family_id, symId, b.name.trim(), cur.length, parseNum(b.min), parseNum(b.max));
      setBandInput((m) => ({ ...m, [symId]: { name: '', min: '', max: '' } }));
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  async function toggleSymCat(symId: string, catId: string) {
    const cur = catLinks[symId] ?? [];
    const next = cur.includes(catId) ? cur.filter((x) => x !== catId) : [...cur, catId];
    try {
      await setSymptomCategories(me.family_id, symId, next);
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  if (medId) {
    return <MedicineCardScreen me={me} medicineId={medId} onClose={() => setMedId(null)} />;
  }
  if (detailSym) {
    return (
      <SymptomTreatmentScreen
        me={me}
        symptom={detailSym}
        onClose={() => setDetailSym(null)}
        onOpenFullCard={(id) => setMedId(id)}
      />
    );
  }

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 18, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, marginBottom: 4 }}>Симптомы и состояния</Text>
      <Text style={[s.muted, { marginBottom: 14 }]}>
        Справочник семьи. Из него собираются схемы: «если симптом в таком состоянии — что обычно делаем».
        Это не диагноз и не назначение.
      </Text>

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <Pressable style={[s.btnGhost, { flexGrow: 1 }]} onPress={seed} disabled={busy}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Завести базовые</Text>
        </Pressable>
        <Pressable style={[s.btnGhost, { flexGrow: 1 }]} onPress={seedTreatments} disabled={busy}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Завести лечение простуды</Text>
        </Pressable>
      </View>

      {err ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{err}</Text> : null}
      {loading && symptoms.length === 0 ? <ActivityIndicator /> : null}
      {!loading && symptoms.length === 0 ? (
        <Text style={s.muted}>Пока пусто. Нажми «Завести базовые» или добавь свой симптом ниже.</Text>
      ) : null}

      {symptoms.map((sym) => {
        const states = statesBySym[sym.id] ?? [];
        const isState = (sym.kind ?? 'state') === 'state';
        return (
          <View key={sym.id} style={[s.card, shadow]}>
            {editId === sym.id ? (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} value={editName} onChangeText={setEditName} autoFocus />
                <Pressable style={[s.btn, { paddingHorizontal: 14, justifyContent: 'center' }]} onPress={saveRename}>
                  <Text style={s.btnText}>ОК</Text>
                </Pressable>
                <Pressable onPress={() => setEditId(null)} style={{ padding: 6 }}>
                  <Text style={{ color: colors.muted }}>отмена</Text>
                </Pressable>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <Pressable style={{ flex: 1 }} onPress={() => { setEditId(sym.id); setEditName(sym.name); }}>
                  <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{sym.name}</Text>
                  <Text style={{ fontSize: 12, color: colors.muted, marginTop: 2 }}>нажми, чтобы переименовать</Text>
                </Pressable>
                <Pressable onPress={() => askDeleteSym(sym)} style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
                  <Text style={{ color: colors.danger, fontSize: 18 }}>✕</Text>
                </Pressable>
              </View>
            )}

            {/* Тип симптома */}
            <View style={[s.row, { marginBottom: isState ? 10 : 0 }]}>
              {SYMPTOM_KIND_OPTIONS.map((o) => {
                const active = (sym.kind ?? 'state') === o.key;
                return (
                  <Pressable key={o.key} onPress={() => setKind(sym, o.key)} style={[s.chip, active && s.chipActive]}>
                    <Text style={{ color: active ? '#fff' : colors.text, fontSize: 13 }}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {isState ? (
              <>
                <View style={[s.row, { marginBottom: 4 }]}>
                  {states.map((st) => (
                    <View
                      key={st.id}
                      style={{
                        flexDirection: 'row', alignItems: 'center', backgroundColor: colors.tint,
                        borderRadius: 999, paddingVertical: 6, paddingLeft: 12, paddingRight: 6, marginRight: 8, marginBottom: 8,
                      }}
                    >
                      <Text style={{ color: colors.text, fontSize: 13 }}>{st.name}</Text>
                      <Pressable onPress={() => removeState(st.id)} style={{ paddingHorizontal: 6, paddingVertical: 2 }}>
                        <Text style={{ color: colors.muted, fontSize: 14 }}>✕</Text>
                      </Pressable>
                    </View>
                  ))}
                  {states.length === 0 ? <Text style={[s.muted, { marginBottom: 8 }]}>Состояний пока нет.</Text> : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    style={[s.input, { flex: 1, marginBottom: 0 }]}
                    value={stateInput[sym.id] ?? ''}
                    onChangeText={(t) => setStateInput((m) => ({ ...m, [sym.id]: t }))}
                    placeholder="добавить состояние (например, зелёные)"
                    onSubmitEditing={() => addState(sym.id)}
                  />
                  <Pressable style={[s.btn, { justifyContent: 'center', paddingHorizontal: 16 }]} onPress={() => addState(sym.id)}>
                    <Text style={s.btnText}>＋</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <Text style={[s.muted, { marginBottom: 6 }]}>Диапазоны — при болезни отмечаем числом или диапазоном.</Text>
                {states.map((st) => (
                  <View key={st.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
                    <Text style={{ flex: 1, color: colors.text, fontSize: 14 }}>
                      {st.name}
                      <Text style={s.muted}>  {bandRangeLabel(st.min_value, st.max_value)}</Text>
                    </Text>
                    <Pressable onPress={() => removeState(st.id)} style={{ paddingHorizontal: 8, paddingVertical: 2 }}>
                      <Text style={{ color: colors.muted, fontSize: 14 }}>✕</Text>
                    </Pressable>
                  </View>
                ))}
                {states.length === 0 ? <Text style={[s.muted, { marginBottom: 6 }]}>Диапазонов пока нет.</Text> : null}
                <TextInput
                  style={[s.input, { marginTop: 6, marginBottom: 6 }]}
                  value={bandInput[sym.id]?.name ?? ''}
                  onChangeText={(t) => updBand(sym.id, { name: t })}
                  placeholder="название диапазона (например, высокая)"
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    style={[s.input, { flex: 1, marginBottom: 0 }]}
                    keyboardType="numeric"
                    value={bandInput[sym.id]?.min ?? ''}
                    onChangeText={(t) => updBand(sym.id, { min: t })}
                    placeholder="от (36.0)"
                  />
                  <TextInput
                    style={[s.input, { flex: 1, marginBottom: 0 }]}
                    keyboardType="numeric"
                    value={bandInput[sym.id]?.max ?? ''}
                    onChangeText={(t) => updBand(sym.id, { max: t })}
                    placeholder="до (37.1)"
                  />
                  <Pressable style={[s.btn, { justifyContent: 'center', paddingHorizontal: 16 }]} onPress={() => addBand(sym.id)}>
                    <Text style={s.btnText}>＋</Text>
                  </Pressable>
                </View>
                <Text style={[s.muted, { marginTop: 4, fontSize: 12 }]}>
                  Нижняя граница включительно, верхняя — начало следующего. Пусто — без границы.
                </Text>
              </>
            )}

            {cats.length > 0 ? (
              <View style={{ marginTop: 10 }}>
                <Text style={[s.muted, { marginBottom: 4, fontSize: 12 }]}>Средства для этого симптома (категории):</Text>
                {catOpen[sym.id] ? (
                  <>
                    <View style={s.row}>
                      {cats.map((c) => {
                        const on = (catLinks[sym.id] ?? []).includes(c.id);
                        return (
                          <Pressable key={c.id} onPress={() => toggleSymCat(sym.id, c.id)} style={[s.chip, on && s.chipActive]}>
                            <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13 }}>{c.name}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Pressable onPress={() => setCatOpen((m) => ({ ...m, [sym.id]: false }))} style={{ paddingVertical: 2 }}>
                      <Text style={{ color: colors.primary, fontSize: 12 }}>свернуть</Text>
                    </Pressable>
                  </>
                ) : (
                  <View style={s.row}>
                    {(catLinks[sym.id] ?? []).length > 0
                      ? cats.filter((c) => (catLinks[sym.id] ?? []).includes(c.id)).map((c) => (
                          <View key={c.id} style={[s.chip, s.chipActive]}>
                            <Text style={{ color: '#fff', fontSize: 13 }}>{c.name}</Text>
                          </View>
                        ))
                      : <Text style={[s.muted, { fontSize: 12, marginRight: 8, marginBottom: 8 }]}>не выбраны</Text>}
                    <Pressable onPress={() => setCatOpen((m) => ({ ...m, [sym.id]: true }))} style={[s.chip, { borderStyle: 'dashed' }]}>
                      <Text style={{ color: colors.primary, fontSize: 13 }}>＋ категории</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ) : null}

            <Pressable onPress={() => setDetailSym(sym)} style={[s.btnGhost, { marginTop: 10 }]}>
              <Text style={{ color: colors.primary, fontWeight: '600' }}>Лечение и когда к врачу ›</Text>
            </Pressable>
          </View>
        );
      })}

      {/* Новый симптом */}
      <Text style={[s.h2, { marginTop: 14, marginBottom: 8 }]}>Новый симптом</Text>
      <View style={[s.row, { marginBottom: 8 }]}>
        {SYMPTOM_KIND_OPTIONS.map((o) => (
          <Pressable key={o.key} onPress={() => setNewKind(o.key)} style={[s.chip, newKind === o.key && s.chipActive]}>
            <Text style={{ color: newKind === o.key ? '#fff' : colors.text, fontSize: 13 }}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={[s.muted, { marginBottom: 8, fontSize: 12 }]}>
        {SYMPTOM_KIND_OPTIONS.find((o) => o.key === newKind)?.hint}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          style={[s.input, { flex: 1, marginBottom: 0 }]}
          value={newName}
          onChangeText={setNewName}
          placeholder="название (например, «Сыпь»)"
          onSubmitEditing={addSym}
        />
        <Pressable style={[s.btn, { justifyContent: 'center', paddingHorizontal: 18 }]} onPress={addSym} disabled={busy}>
          <Text style={s.btnText}>＋</Text>
        </Pressable>
      </View>
      <View style={{ height: 30 }} />
    </ScrollView>
  );
}
