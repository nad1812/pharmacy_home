import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person, Illness, Symptom } from '../types';
import {
  listIllnesses, listSymptoms, createIllness, setIllnessSymptoms, renameIllness, deleteIllness, seedColdIllness,
} from '../lib/db';
import { s, colors } from '../theme';
import { confirmAsync, notify } from '../lib/ui';

export default function IllnessScreen({ me }: { me: Person }) {
  const [items, setItems] = useState<Illness[]>([]);
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seeded = useRef(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      let [ill, syms] = await Promise.all([listIllnesses(me.family_id), listSymptoms(me.family_id)]);
      if (!ill.length && !seeded.current) {
        seeded.current = true;
        try { await seedColdIllness(me.family_id); ill = await listIllnesses(me.family_id); } catch { /* мягко */ }
      }
      setItems(ill); setSymptoms(syms);
    } catch (e: any) { setErr(e?.message ?? String(e)); }
    finally { setLoading(false); }
  }, [me.family_id]);

  useEffect(() => { load(); }, [load]);

  function resetForm() { setFormOpen(false); setEditId(null); setName(''); setPicked([]); }
  function openAdd() { resetForm(); setFormOpen(true); }
  function openEdit(it: Illness) {
    setEditId(it.id); setName(it.name); setPicked((it.symptoms ?? []).map((x) => x.id)); setFormOpen(true);
  }
  function toggle(id: string) { setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); }

  async function save() {
    if (!name.trim()) { notify('Укажи название болезни'); return; }
    setBusy(true);
    try {
      if (editId) { await renameIllness(editId, name); await setIllnessSymptoms(me.family_id, editId, picked); }
      else { await createIllness(me.family_id, name, 'all', picked); }
      resetForm(); await load();
    } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
    finally { setBusy(false); }
  }
  async function del(it: Illness) {
    const ok = await confirmAsync(`Удалить болезнь «${it.name}»?`, 'Удалить?');
    if (!ok) return;
    try { await deleteIllness(it.id); await load(); } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 18, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, marginBottom: 4 }}>Болезни</Text>
      <Text style={[s.muted, { marginBottom: 14 }]}>
        Шаблоны: название + набор симптомов. При «Кто-то заболел» выбираешь болезнь — подтянутся её симптомы. Лечение — на симптомах.
      </Text>

      {err ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{err}</Text> : null}
      {loading && items.length === 0 ? <ActivityIndicator /> : null}

      {items.map((it) => (
        <View key={it.id} style={s.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Text style={[s.h2, { flex: 1 }]}>{it.name}</Text>
            <Pressable onPress={() => openEdit(it)} style={{ paddingHorizontal: 8 }}><Text style={{ color: colors.primary, fontSize: 13 }}>изменить</Text></Pressable>
            <Pressable onPress={() => del(it)}><Text style={{ color: colors.danger, fontSize: 18 }}>✕</Text></Pressable>
          </View>
          <View style={s.row}>
            {(it.symptoms ?? []).map((x) => (
              <View key={x.id} style={[s.chip, { backgroundColor: colors.tint }]}><Text style={{ color: colors.text, fontSize: 13 }}>{x.name}</Text></View>
            ))}
            {(it.symptoms ?? []).length === 0 ? <Text style={s.muted}>симптомы не выбраны</Text> : null}
          </View>
        </View>
      ))}

      {formOpen ? (
        <View style={s.card}>
          <Text style={[s.h2, { marginBottom: 8 }]}>{editId ? 'Изменить болезнь' : 'Новая болезнь'}</Text>
          <TextInput style={s.input} value={name} onChangeText={setName} placeholder="название (например, Простуда)" />
          <Text style={[s.muted, { marginBottom: 6, fontSize: 12 }]}>Симптомы болезни:</Text>
          <View style={s.row}>
            {symptoms.map((x) => {
              const on = picked.includes(x.id);
              return (
                <Pressable key={x.id} onPress={() => toggle(x.id)} style={[s.chip, on && s.chipActive]}>
                  <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13 }}>{x.name}</Text>
                </Pressable>
              );
            })}
            {symptoms.length === 0 ? <Text style={s.muted}>Сначала заведи симптомы на экране «Симптомы».</Text> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Pressable style={[s.btn, { flex: 1 }]} onPress={save} disabled={busy}><Text style={s.btnText}>Сохранить</Text></Pressable>
            <Pressable style={[s.btnGhost, { paddingHorizontal: 16 }]} onPress={resetForm}><Text>Отмена</Text></Pressable>
          </View>
        </View>
      ) : (
        <Pressable style={[s.btnGhost, { marginTop: 4 }]} onPress={openAdd}><Text style={{ color: colors.primary, fontWeight: '600' }}>＋ Болезнь</Text></Pressable>
      )}
      <View style={{ height: 30 }} />
    </ScrollView>
  );
}
