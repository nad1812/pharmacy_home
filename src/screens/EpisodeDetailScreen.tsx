import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import type {
  Person, Episode, EpisodeSymptom, Symptom, SymptomState, EpisodeTreatmentItem,
  EpisodeEvent, PrescriptionRow, Medicine, PackageRow,
} from '../types';
import { DYN_OPTIONS, classifyBand, SPECIALTIES, availFromStock, availRank } from '../types';
import {
  listEpisodeSymptoms, addEpisodeSymptom, removeEpisodeSymptom, markEpisodeSymptom, setEpisodeStart,
  listSymptoms, addSymptom, listSymptomStates, listMedicines, listPackages,
  loadTreatment, ensureTreatmentItems, listTreatmentItems, setTreatmentItemActive, addTreatmentItem, deleteTreatmentItem,
  listEvents, addEvent, findOrCreateDoctor, listPrescriptions, createPrescription, finishEpisode,
} from '../lib/db';
import { s, colors } from '../theme';
import { confirmAsync, notify } from '../lib/ui';

function fmtDate(d: string | null): string {
  if (!d) return '';
  const [y, m, day] = d.slice(0, 10).split('-');
  if (!y || !m || !day) return d;
  return `${day}.${m}.${y.slice(2)}`;
}
function daysSince(d: string | null): number {
  if (!d) return 1;
  const start = new Date(d.slice(0, 10) + 'T00:00:00');
  const ms = Date.now() - start.getTime();
  return Math.max(0, Math.floor(ms / 86400000)) + 1;
}
function numOrNull(v: string): number | null {
  const t = v.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isNaN(n) ? null : n;
}

// Строка-черновик лекарства в форме назначения.
type RxItem = { key: string; medicineId: string | null; name: string; isNew: boolean; regimen: string };

export default function EpisodeDetailScreen({
  me, episode, onClose,
}: {
  me: Person; episode: Episode; onClose: () => void;
}) {
  const [eps, setEps] = useState<EpisodeSymptom[]>([]);
  const [allSymptoms, setAllSymptoms] = useState<Symptom[]>([]);
  const [statesBySym, setStatesBySym] = useState<Record<string, SymptomState[]>>({});
  const [meds, setMeds] = useState<Medicine[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [items, setItems] = useState<EpisodeTreatmentItem[]>([]);
  const [events, setEvents] = useState<EpisodeEvent[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRow[]>([]);
  const [startedAt, setStartedAt] = useState(episode.started_at);
  const [status, setStatus] = useState(episode.status);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [newSymptom, setNewSymptom] = useState('');
  const [noteText, setNoteText] = useState('');

  const [editDate, setEditDate] = useState(false);
  const [dateInput, setDateInput] = useState(episode.started_at.slice(0, 10));
  const [valInput, setValInput] = useState<Record<string, string>>({});
  const [addFor, setAddFor] = useState<string | null>(null);
  const [addFilter, setAddFilter] = useState('');

  const today = new Date().toISOString().slice(0, 10);
  const [rxOpen, setRxOpen] = useState(false);
  const [rxDate, setRxDate] = useState(today);
  const [rxSpec, setRxSpec] = useState<string>(SPECIALTIES[0]);
  const [rxDiag, setRxDiag] = useState('');
  const [rxAnalyses, setRxAnalyses] = useState('');
  const [rxItems, setRxItems] = useState<RxItem[]>([]);
  const [rxSymIds, setRxSymIds] = useState<string[]>([]);
  const [rxPick, setRxPick] = useState(false);
  const [rxFilter, setRxFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const [es, syms, states, m, pk, ev, rx] = await Promise.all([
        listEpisodeSymptoms(episode.id),
        listSymptoms(me.family_id),
        listSymptomStates(me.family_id),
        listMedicines(me.family_id).catch(() => [] as Medicine[]),
        listPackages(me.family_id).catch(() => [] as PackageRow[]),
        listEvents(episode.id).catch(() => [] as EpisodeEvent[]),
        listPrescriptions(episode.id).catch(() => [] as PrescriptionRow[]),
      ]);
      setEps(es); setAllSymptoms(syms); setMeds(m); setPackages(pk); setEvents(ev); setPrescriptions(rx);
      const by: Record<string, SymptomState[]> = {};
      for (const st of states) { if (!by[st.symptom_id]) by[st.symptom_id] = []; by[st.symptom_id].push(st); }
      setStatesBySym(by);
      // заполнить «что лечим» из лечения каждого симптома (идемпотентно)
      await Promise.all(es.map(async (e) => {
        try { const c = await loadTreatment(me.family_id, e.symptom_id); await ensureTreatmentItems(me.family_id, episode.id, e.symptom_id, c); } catch { /* мягко */ }
      }));
      const its = await listTreatmentItems(episode.id).catch(() => [] as EpisodeTreatmentItem[]);
      setItems(its);
      // поля ввода числа
      const vi: Record<string, string> = {};
      for (const e of es) if (e.current_value != null) vi[e.id] = String(e.current_value);
      setValInput(vi);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [episode.id, me.family_id]);

  useEffect(() => { load(); }, [load]);

  const dayN = daysSince(startedAt);
  const inEpisode = new Set(eps.map((e) => e.symptom_id));
  const addable = allSymptoms.filter((sy) => !inEpisode.has(sy.id));

  function kindOf(symptomId: string): string {
    return allSymptoms.find((x) => x.id === symptomId)?.kind ?? 'state';
  }
  function statesArr(e: EpisodeSymptom): string[] {
    return (e.current_states ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  }
  function medStock(medId: string | null): { label: string; cls: 'ok' | 'low' | 'no' } | null {
    if (!medId) return null;
    const mine = packages.filter((p) => p.medicine_id === medId);
    if (!mine.length) return { label: 'нет', cls: 'no' };
    let bestRank = 0;
    for (const p of mine) bestRank = Math.max(bestRank, availRank(availFromStock(p.stock_state)));
    if (bestRank >= 2) return { label: 'есть', cls: 'ok' };
    if (bestRank === 1) return { label: 'мало', cls: 'low' };
    return { label: 'нет', cls: 'no' };
  }
  function stkColor(cls: 'ok' | 'low' | 'no'): string {
    return cls === 'ok' ? colors.primaryDark : cls === 'low' ? colors.warn : colors.danger;
  }

  async function saveDate() {
    try { await setEpisodeStart(episode.id, dateInput); setStartedAt(dateInput); setEditDate(false); }
    catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  async function addExisting(symptomId: string) {
    setBusy(true); setErr(null);
    try {
      await addEpisodeSymptom(me.family_id, episode.id, symptomId);
      const nm = allSymptoms.find((x) => x.id === symptomId)?.name ?? 'симптом';
      await addEvent(me.family_id, episode.id, { type: 'symptom', text: `добавился: ${nm}`, symptom_id: symptomId }).catch(() => {});
      await load();
    } catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }
  async function addNew() {
    const name = newSymptom.trim();
    if (!name) return;
    setBusy(true); setErr(null);
    try {
      const existing = allSymptoms.find((x) => x.name.toLowerCase() === name.toLowerCase());
      const sym = existing ?? (await addSymptom(me.family_id, name));
      if (!inEpisode.has(sym.id)) {
        await addEpisodeSymptom(me.family_id, episode.id, sym.id);
        await addEvent(me.family_id, episode.id, { type: 'symptom', text: `добавился: ${sym.name}`, symptom_id: sym.id }).catch(() => {});
      }
      setNewSymptom(''); await load();
    } catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }
  async function removeSym(id: string) {
    const ok = await confirmAsync('Убрать симптом из инцидента?', 'Убрать?');
    if (!ok) return;
    setBusy(true);
    try { await removeEpisodeSymptom(id); await load(); }
    catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }
  async function toggleState(e: EpisodeSymptom, stateId: string) {
    const cur = statesArr(e);
    const next = cur.includes(stateId) ? cur.filter((x) => x !== stateId) : [...cur, stateId];
    try { await markEpisodeSymptom(me.family_id, e.id, { states: next }); await load(); }
    catch (er: any) { notify('Ошибка', er?.message ?? String(er)); }
  }
  async function saveValue(e: EpisodeSymptom) {
    try { await markEpisodeSymptom(me.family_id, e.id, { value: numOrNull(valInput[e.id] ?? '') }); await load(); }
    catch (er: any) { notify('Ошибка', er?.message ?? String(er)); }
  }
  async function setDyn(e: EpisodeSymptom, dyn: string) {
    const next = e.current_dynamic === dyn ? null : dyn;
    try { await markEpisodeSymptom(me.family_id, e.id, { dynamic: next }); await load(); }
    catch (er: any) { notify('Ошибка', er?.message ?? String(er)); }
  }
  async function toggleItem(it: EpisodeTreatmentItem) {
    try { await setTreatmentItemActive(it.id, !it.active); await load(); }
    catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  async function pickAddMed(symptomId: string, med: Medicine) {
    try { await addTreatmentItem(me.family_id, episode.id, symptomId, med.name, med.id); setAddFor(null); setAddFilter(''); await load(); }
    catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  async function removeItem(it: EpisodeTreatmentItem) {
    try { await deleteTreatmentItem(it.id); await load(); }
    catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  async function addNote() {
    const t = noteText.trim();
    if (!t) return;
    try { await addEvent(me.family_id, episode.id, { type: 'note', text: t }); setNoteText(''); await load(); }
    catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  function resetRx() {
    setRxOpen(false); setRxDate(today); setRxSpec(SPECIALTIES[0]); setRxDiag(''); setRxAnalyses('');
    setRxItems([]); setRxSymIds([]); setRxPick(false); setRxFilter('');
  }
  function rxAddExisting(m: Medicine) {
    if (!rxItems.some((it) => it.medicineId === m.id)) {
      setRxItems((prev) => [...prev, { key: `e${m.id}`, medicineId: m.id, name: m.name, isNew: false, regimen: '' }]);
    }
    setRxPick(false); setRxFilter('');
  }
  function rxAddNew(nm: string) {
    const name = nm.trim(); if (!name) return;
    setRxItems((prev) => [...prev, { key: `n${Date.now()}`, medicineId: null, name, isNew: true, regimen: '' }]);
    setRxPick(false); setRxFilter('');
  }
  function rxSetRegimen(key: string, v: string) { setRxItems((prev) => prev.map((it) => (it.key === key ? { ...it, regimen: v } : it))); }
  function rxRemove(key: string) { setRxItems((prev) => prev.filter((it) => it.key !== key)); }
  function rxToggleSym(id: string) { setRxSymIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])); }
  async function saveRx() {
    setBusy(true);
    try {
      const doctorId = await findOrCreateDoctor(me.family_id, rxSpec);
      const items = rxItems.map((it) => ({
        medicineId: it.medicineId, isNew: it.isNew, name: it.name, regimen: it.regimen.trim() || null,
      }));
      await createPrescription(me.family_id, episode.id, {
        issuedAt: rxDate || today, doctorId,
        diagnosis: rxDiag.trim() || null, regimenText: null, freeText: rxAnalyses.trim() || null,
        items, symptomIds: rxSymIds,
      });
      await addEvent(me.family_id, episode.id, { type: 'action', text: `${rxSpec}: назначение` }).catch(() => {});
      resetRx(); await load();
    } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); } finally { setBusy(false); }
  }
  async function finish() {
    setBusy(true);
    try { await finishEpisode(episode.id); setStatus('finished'); }
    catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }

  const activeItems = items.filter((i) => i.active);
  const restItems = items.filter((i) => !i.active);

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      {/* Шапка */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 2 }}>
        <View style={{ flex: 1 }}>
          <Text style={s.h1}>{episode.diagnosis ? `${episode.diagnosis} · ` : ''}{episode.person?.name ?? 'Инцидент'}</Text>
          {editDate ? (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, alignItems: 'center' }}>
              <TextInput style={[s.input, { marginBottom: 0, width: 140 }]} value={dateInput} onChangeText={setDateInput} placeholder="2026-10-13" />
              <Pressable onPress={saveDate}><Text style={{ color: colors.primary }}>ок</Text></Pressable>
            </View>
          ) : (
            <Text style={s.muted}>
              болеем с {fmtDate(startedAt)} · {status === 'active' ? `день ${dayN}` : `закрыт ${fmtDate(episode.ended_at)}`}
              {status === 'active' ? <Text onPress={() => { setDateInput(startedAt.slice(0, 10)); setEditDate(true); }} style={{ color: colors.primary }}>  · изменить дату</Text> : null}
            </Text>
          )}
        </View>
        <Pressable style={s.btnGhost} onPress={onClose}><Text>Готово</Text></Pressable>
      </View>

      {err ? <Text style={{ color: colors.danger, marginVertical: 8 }}>{err}</Text> : null}
      {loading ? <ActivityIndicator style={{ marginVertical: 10 }} /> : null}

      {/* Симптомы и контроль */}
      <Text style={[s.h2, { marginTop: 14, marginBottom: 8 }]}>Симптомы и контроль</Text>
      {eps.length === 0 && !loading ? <Text style={s.muted}>Пока не отмечено симптомов. Добавь ниже.</Text> : null}

      {eps.map((e) => {
        const name = e.symptom?.name ?? 'Симптом';
        const isValue = e.symptom ? kindOf(e.symptom.id) === 'value' : false;
        const sts = e.symptom ? (statesBySym[e.symptom.id] ?? []) : [];
        const chosen = statesArr(e);
        const band = isValue && e.current_value != null ? classifyBand(sts, e.current_value) : null;
        return (
          <View key={e.id} style={s.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
              <Text style={[s.h2, { flex: 1 }]}>{name}</Text>
              <Pressable onPress={() => removeSym(e.id)} disabled={busy}><Text style={{ color: colors.muted }}>убрать</Text></Pressable>
            </View>

            {isValue ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TextInput
                  style={[s.input, { marginBottom: 0, width: 96, textAlign: 'center' }]}
                  value={valInput[e.id] ?? ''} keyboardType="numeric"
                  onChangeText={(t) => setValInput((m) => ({ ...m, [e.id]: t }))}
                  onBlur={() => saveValue(e)} onSubmitEditing={() => saveValue(e)}
                  placeholder="37.9"
                />
                {band ? <Text style={{ color: colors.primaryDark, fontSize: 13 }}>{band.name}</Text> : null}
              </View>
            ) : (
              <View style={s.row}>
                {sts.map((st) => {
                  const on = chosen.includes(st.id);
                  return (
                    <Pressable key={st.id} onPress={() => toggleState(e, st.id)} style={[s.chip, on && s.chipActive]}>
                      <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13 }}>{st.name}</Text>
                    </Pressable>
                  );
                })}
                {sts.length === 0 ? <Text style={s.muted}>состояний нет — заведи на «Симптомы»</Text> : null}
              </View>
            )}

            {dayN > 1 ? (
              <>
                <Text style={[s.muted, { fontSize: 11, marginTop: 8, marginBottom: 4 }]}>Динамика за сегодня:</Text>
                <View style={s.row}>
                  {DYN_OPTIONS.map((o) => {
                    const on = e.current_dynamic === o.key;
                    return (
                      <Pressable key={o.key} onPress={() => setDyn(e, o.key)} style={[s.chip, on && s.chipActive]}>
                        <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13 }}>{o.mark} {o.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}
          </View>
        );
      })}

      <View style={s.row}>
        {addable.map((sy) => (
          <Pressable key={sy.id} onPress={() => addExisting(sy.id)} style={[s.chip, { borderStyle: 'dashed' }]} disabled={busy}>
            <Text style={{ color: colors.primary }}>+ {sy.name}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput style={[s.input, { marginTop: 8 }]} value={newSymptom} onChangeText={setNewSymptom} placeholder="новый симптом" onSubmitEditing={addNew} />

      {/* Что лечим сейчас */}
      <Text style={[s.h2, { marginTop: 14, marginBottom: 8 }]}>Что лечим сейчас</Text>
      {eps.map((e) => {
        if (!e.symptom) return null;
        const symItems = items.filter((i) => i.symptom_id === e.symptom!.id);
        const groups: string[] = [];
        for (const it of symItems) { const g = it.group_name ?? '—'; if (!groups.includes(g)) groups.push(g); }
        return (
          <View key={e.id} style={s.card}>
            <Text style={[s.h2, { fontSize: 15, marginBottom: 2 }]}>{e.symptom.name}</Text>
            {symItems.length === 0 ? (
              <Text style={s.muted}>Лечение не заведено — на экране «Симптомы» → {e.symptom.name}.</Text>
            ) : groups.map((g) => (
              <View key={g}>
                <Text style={[s.muted, { fontSize: 11, marginTop: 8, marginBottom: 2 }]}>{g}</Text>
                {symItems.filter((i) => (i.group_name ?? '—') === g).map((it) => {
                  const stk = medStock(it.medicine_id);
                  return (
                    <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6 }}>
                      <Pressable onPress={() => toggleItem(it)} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}>
                        <View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: it.active ? colors.primary : '#cfd9d4', backgroundColor: it.active ? colors.primary : '#fff', alignItems: 'center', justifyContent: 'center' }}>
                          <Text style={{ color: '#fff', fontSize: 13 }}>{it.active ? '✓' : ''}</Text>
                        </View>
                        <Text style={{ flex: 1, fontSize: 14, color: it.active ? colors.text : colors.muted }}>{it.label}</Text>
                      </Pressable>
                      {stk ? <Text style={{ fontSize: 12, fontWeight: '600', color: stkColor(stk.cls) }}>{stk.label}</Text> : null}
                      {it.group_name === 'Добавлено' ? <Pressable onPress={() => removeItem(it)}><Text style={{ color: colors.danger, fontSize: 12 }}>✕</Text></Pressable> : null}
                    </View>
                  );
                })}
              </View>
            ))}

            {addFor === e.symptom.id ? (
              <View style={{ marginTop: 8, backgroundColor: '#fbfdfc', borderRadius: 11, borderWidth: 1, borderColor: colors.border, padding: 10 }}>
                <TextInput style={s.input} value={addFilter} onChangeText={setAddFilter} placeholder="поиск лекарства" autoFocus />
                {meds.filter((m) => (addFilter.trim() ? m.name.toLowerCase().includes(addFilter.trim().toLowerCase()) : true)).slice(0, 15).map((m) => (
                  <Pressable key={m.id} onPress={() => pickAddMed(e.symptom!.id, m)} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#eef4f1' }}>
                    <Text style={{ color: colors.text }}>{m.name}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => { setAddFor(null); setAddFilter(''); }} style={{ paddingVertical: 8, alignItems: 'center' }}><Text style={{ color: colors.muted }}>отмена</Text></Pressable>
              </View>
            ) : (
              <Pressable style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start', marginTop: 8 }]} onPress={() => { setAddFor(e.symptom!.id); setAddFilter(''); }}>
                <Text style={{ color: colors.primary }}>＋ добавить лекарство</Text>
              </Pressable>
            )}
          </View>
        );
      })}

      {/* Лекарства инцидента */}
      <Text style={[s.h2, { marginTop: 14, marginBottom: 8 }]}>Лекарства инцидента</Text>
      <View style={[s.card, { backgroundColor: colors.tint, borderColor: '#c7ded2' }]}>
        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primaryDark, marginBottom: 2 }}>✓ Используем сейчас · {activeItems.length}</Text>
        {activeItems.length === 0 ? <Text style={s.muted}>Пока ничего не выбрано.</Text> : activeItems.map((it) => {
          const stk = medStock(it.medicine_id);
          return (
            <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#dcebe2' }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />
              <Text style={{ flex: 1, fontSize: 14, color: colors.text }}>{it.label}</Text>
              {stk ? <Text style={{ fontSize: 12, fontWeight: '600', color: stkColor(stk.cls) }}>{stk.label}{stk.cls !== 'ok' ? ' · докупить' : ''}</Text> : null}
            </View>
          );
        })}
      </View>
      <View style={s.card}>
        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.muted, marginBottom: 2 }}>Может понадобиться · {restItems.length}</Text>
        {restItems.length === 0 ? <Text style={s.muted}>—</Text> : restItems.map((it) => {
          const stk = medStock(it.medicine_id);
          return (
            <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#f0f4f2' }}>
              <Pressable onPress={() => toggleItem(it)}><Text style={{ color: colors.primary, fontWeight: '700', width: 16, textAlign: 'center' }}>＋</Text></Pressable>
              <Text style={{ flex: 1, fontSize: 14, color: colors.muted }}>{it.label}</Text>
              {stk ? <Text style={{ fontSize: 12, fontWeight: '600', color: stkColor(stk.cls) }}>{stk.label}</Text> : null}
            </View>
          );
        })}
      </View>

      {/* Назначения врача */}
      <Text style={[s.h2, { marginTop: 14, marginBottom: 8 }]}>Назначения врача</Text>
      {prescriptions.map((p) => (
        <View key={p.id} style={s.card}>
          <Text style={{ fontWeight: '700', color: colors.text }}>{p.doctor?.specialty ?? p.doctor?.name ?? 'Врач'} · {fmtDate(p.issued_at)}</Text>
          {p.diagnosis ? <Text style={{ color: colors.text, marginTop: 2 }}>Диагноз: {p.diagnosis}</Text> : null}
          {p.symptoms && p.symptoms.length ? (
            <View style={[s.row, { marginTop: 6 }]}>
              {p.symptoms.map((sy) => (
                <View key={sy.id} style={s.chip}><Text style={{ fontSize: 12, color: colors.text }}>{sy.name}</Text></View>
              ))}
            </View>
          ) : null}
          {p.items && p.items.length ? (
            <View style={{ marginTop: 6 }}>
              {p.items.map((it) => (
                <Text key={it.id} style={{ fontSize: 14, color: colors.text, paddingVertical: 2 }}>
                  • {it.medicine?.name ?? it.free_text ?? 'лекарство'}{it.regimen ? <Text style={s.muted}>  — {it.regimen}</Text> : null}
                </Text>
              ))}
            </View>
          ) : null}
          {p.free_text ? <Text style={[s.muted, { marginTop: 4 }]}>Анализы: {p.free_text}</Text> : null}
        </View>
      ))}
      {rxOpen ? (
        <View style={s.card}>
          <Text style={[s.muted, { fontSize: 11, marginBottom: 4 }]}>Дата визита</Text>
          <TextInput style={s.input} value={rxDate} onChangeText={setRxDate} placeholder="2026-10-12" />
          <Text style={[s.muted, { fontSize: 11, marginBottom: 4 }]}>Специальность</Text>
          <View style={[s.row, { marginBottom: 6 }]}>
            {SPECIALTIES.map((sp) => (
              <Pressable key={sp} onPress={() => setRxSpec(sp)} style={[s.chip, rxSpec === sp && s.chipActive]}>
                <Text style={{ color: rxSpec === sp ? '#fff' : colors.text, fontSize: 13 }}>{sp}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[s.muted, { fontSize: 11, marginBottom: 4 }]}>Диагноз</Text>
          <TextInput style={s.input} value={rxDiag} onChangeText={setRxDiag} placeholder="например, ОРВИ" />
          <Text style={[s.muted, { fontSize: 11, marginBottom: 4 }]}>Анализы</Text>
          <TextInput style={s.input} value={rxAnalyses} onChangeText={setRxAnalyses} placeholder="сдавали / результаты" />

          <Text style={[s.muted, { fontSize: 11, marginBottom: 4, marginTop: 4 }]}>Что прописал</Text>
          {rxItems.map((it) => (
            <View key={it.key} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, marginBottom: 8, backgroundColor: '#fbfdfc' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.text }}>{it.name}</Text>
                <Text style={{ fontSize: 10, fontWeight: '800', color: it.isNew ? colors.primary : colors.primaryDark }}>{it.isNew ? 'новое → в остатки' : 'из аптечки'}</Text>
                <Pressable onPress={() => rxRemove(it.key)} style={{ marginLeft: 10 }}><Text style={{ color: colors.danger, fontSize: 12 }}>✕</Text></Pressable>
              </View>
              <TextInput style={[s.input, { marginBottom: 0 }]} value={it.regimen} onChangeText={(t) => rxSetRegimen(it.key, t)} placeholder="как принимать (напр.: 1 табл. 2р/д, 5 дн)" />
            </View>
          ))}
          {rxPick ? (
            <View style={{ backgroundColor: '#fbfdfc', borderRadius: 11, borderWidth: 1, borderColor: colors.border, padding: 10, marginBottom: 8 }}>
              <TextInput style={s.input} value={rxFilter} onChangeText={setRxFilter} placeholder="поиск или новое название" autoFocus />
              {meds.filter((m) => (rxFilter.trim() ? m.name.toLowerCase().includes(rxFilter.trim().toLowerCase()) : true)).slice(0, 12).map((m) => (
                <Pressable key={m.id} onPress={() => rxAddExisting(m)} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#eef4f1' }}>
                  <Text style={{ color: colors.text }}>{m.name} <Text style={s.muted}>· из аптечки</Text></Text>
                </Pressable>
              ))}
              {rxFilter.trim() && !meds.some((m) => m.name.toLowerCase() === rxFilter.trim().toLowerCase()) ? (
                <Pressable onPress={() => rxAddNew(rxFilter)} style={{ paddingVertical: 9 }}>
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>＋ Завести новое: «{rxFilter.trim()}» → в остатки</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => { setRxPick(false); setRxFilter(''); }} style={{ paddingVertical: 8, alignItems: 'center' }}><Text style={{ color: colors.muted }}>отмена</Text></Pressable>
            </View>
          ) : (
            <Pressable style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start' }]} onPress={() => { setRxPick(true); setRxFilter(''); }}>
              <Text style={{ color: colors.primary }}>＋ добавить лекарство</Text>
            </Pressable>
          )}
          <Text style={[s.muted, { fontSize: 10.5, marginTop: 6 }]}>Новое лекарство заведётся в «Остатки от лечения».</Text>

          {eps.length ? (
            <>
              <Text style={[s.muted, { fontSize: 11, marginBottom: 4, marginTop: 10 }]}>К каким симптомам (необязательно)</Text>
              <View style={s.row}>
                {eps.map((e) => {
                  const sy = e.symptom; if (!sy) return null;
                  const on = rxSymIds.includes(sy.id);
                  return (
                    <Pressable key={e.id} onPress={() => rxToggleSym(sy.id)} style={[s.chip, on && s.chipActive]}>
                      <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13 }}>{sy.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Pressable style={[s.btn, { flex: 1 }]} onPress={saveRx} disabled={busy}><Text style={s.btnText}>Сохранить</Text></Pressable>
            <Pressable style={[s.btnGhost, { paddingHorizontal: 16 }]} onPress={resetRx}><Text>Отмена</Text></Pressable>
          </View>
        </View>
      ) : (
        <Pressable style={s.btnGhost} onPress={() => { resetRx(); setRxOpen(true); }} disabled={busy}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>＋ Обращение к врачу</Text>
        </Pressable>
      )}

      {/* Что было */}
      <Text style={[s.h2, { marginTop: 14, marginBottom: 8 }]}>Что было</Text>
      <View style={s.card}>
        <View style={{ paddingVertical: 2 }}><Text style={{ fontSize: 12.5, color: colors.text }}>{fmtDate(startedAt)} — начали{episode.diagnosis ? ` · ${episode.diagnosis}` : ''}</Text></View>
        {events.map((e) => (
          <View key={e.id} style={{ paddingVertical: 2 }}><Text style={{ fontSize: 12.5, color: colors.text }}>{fmtDate(e.at)} — {e.text ?? e.type}</Text></View>
        ))}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} value={noteText} onChangeText={setNoteText} placeholder="заметка дня" onSubmitEditing={addNote} />
          <Pressable style={[s.btn, { justifyContent: 'center', paddingHorizontal: 16 }]} onPress={addNote}><Text style={s.btnText}>＋</Text></Pressable>
        </View>
      </View>

      {status === 'active' ? (
        <Pressable style={[s.btn, { marginTop: 12 }]} onPress={finish} disabled={busy}>
          <Text style={s.btnText}>Завершить инцидент</Text>
        </Pressable>
      ) : null}
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}
