import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person, Episode, Symptom, Illness } from '../types';
import {
  listEpisodes, listFamilyMembers, createEpisode, addEpisodeSymptom, setEpisodeDiagnosis,
  listSymptoms, listIllnesses, seedColdIllness,
} from '../lib/db';
import { s, colors } from '../theme';
import EpisodeDetailScreen from './EpisodeDetailScreen';

function fmtDate(d: string): string {
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return d;
  return `${day}.${m}.${y.slice(2)}`;
}

export default function EpisodesTab({
  me, autoStart = false, onAutoStartHandled,
}: {
  me: Person; autoStart?: boolean; onAutoStartHandled?: () => void;
}) {
  const [items, setItems] = useState<Episode[]>([]);
  const [members, setMembers] = useState<Person[]>([]);
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [illnesses, setIllnesses] = useState<Illness[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState<Episode | null>(null);
  const seeded = useRef(false);

  const today = new Date().toISOString().slice(0, 10);
  const [starting, setStarting] = useState(false);
  const [startPerson, setStartPerson] = useState<Person | null>(null);
  const [illnessName, setIllnessName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(today);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [eps, mem, syms] = await Promise.all([
        listEpisodes(me.family_id),
        listFamilyMembers(me.family_id),
        listSymptoms(me.family_id).catch(() => [] as Symptom[]),
      ]);
      setItems(eps); setMembers(mem); setSymptoms(syms);
      let ill = await listIllnesses(me.family_id).catch(() => [] as Illness[]);
      if (!ill.length && !seeded.current) {
        seeded.current = true;
        try { await seedColdIllness(me.family_id); ill = await listIllnesses(me.family_id); } catch { /* мягко */ }
      }
      setIllnesses(ill);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (autoStart) { setStarting(true); onAutoStartHandled?.(); }
  }, [autoStart, onAutoStartHandled]);

  function resetStart() { setStarting(false); setStartPerson(null); setIllnessName(''); setPicked([]); setStartDate(today); }
  function pickPerson(p: Person) { setStartPerson(p); }
  function pickIllness(ill: Illness) { setIllnessName(ill.name); setPicked((ill.symptoms ?? []).map((x) => x.id)); }
  function pickCustom() { setIllnessName(''); setPicked([]); }
  function toggleSym(id: string) { setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])); }

  async function createNow() {
    if (!startPerson) return;
    setBusy(true); setErr(null);
    try {
      const id = await createEpisode(me.family_id, startPerson.id, startDate || today);
      if (illnessName.trim()) await setEpisodeDiagnosis(id, illnessName.trim());
      for (const sid of picked) await addEpisodeSymptom(me.family_id, id, sid);
      const person = startPerson;
      resetStart();
      await load();
      setOpened({
        id, person_id: person.id, started_at: startDate || today,
        ended_at: null, status: 'active', diagnosis: illnessName.trim() || null,
        person: { name: person.name },
      });
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  if (opened) {
    return <EpisodeDetailScreen me={me} episode={opened} onClose={() => { setOpened(null); load(); }} />;
  }

  const customOn = illnessName.trim() === '';

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.pad}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={s.h1}>Инциденты</Text>
        {!starting ? (
          <Pressable style={[s.btn, { paddingHorizontal: 14, paddingVertical: 8 }]} onPress={() => setStarting(true)}>
            <Text style={s.btnText}>＋ Кто-то заболел</Text>
          </Pressable>
        ) : null}
      </View>

      {err ? <Text style={{ color: colors.danger, marginBottom: 10 }}>{err}</Text> : null}

      {/* Шаг 1 — кто */}
      {starting && !startPerson ? (
        <View style={s.card}>
          <Text style={[s.h2, { marginBottom: 8 }]}>Кто заболел?</Text>
          <View style={s.row}>
            {members.map((p) => (
              <Pressable key={p.id} style={s.chip} onPress={() => pickPerson(p)} disabled={busy}>
                <Text style={{ color: colors.text }}>{p.name}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={[s.btnGhost, { marginTop: 10 }]} onPress={resetStart}><Text>Отмена</Text></Pressable>
        </View>
      ) : null}

      {/* Шаг 2 — болезнь, дата, симптомы */}
      {starting && startPerson ? (
        <View style={s.card}>
          <Text style={[s.h2, { marginBottom: 8 }]}>{startPerson.name} — что за болезнь?</Text>
          <View style={[s.row, { marginBottom: 8 }]}>
            {illnesses.map((ill) => {
              const on = illnessName.trim().toLowerCase() === ill.name.trim().toLowerCase();
              return (
                <Pressable key={ill.id} style={[s.chip, on && s.chipActive]} onPress={() => pickIllness(ill)}>
                  <Text style={{ color: on ? '#fff' : colors.text }}>{ill.name}</Text>
                </Pressable>
              );
            })}
            <Pressable style={[s.chip, customOn && s.chipActive]} onPress={pickCustom}>
              <Text style={{ color: customOn ? '#fff' : colors.text }}>Свой набор</Text>
            </Pressable>
          </View>

          <Text style={[s.muted, { marginBottom: 4, fontSize: 12 }]}>Название</Text>
          <TextInput style={s.input} value={illnessName} onChangeText={setIllnessName} placeholder="например, Простуда" />

          <Text style={[s.muted, { marginBottom: 4, fontSize: 12 }]}>Болеем с (дата)</Text>
          <TextInput style={s.input} value={startDate} onChangeText={setStartDate} placeholder="2026-10-13" />

          <Text style={[s.muted, { marginBottom: 6, fontSize: 12 }]}>Симптомы в этот раз</Text>
          <View style={s.row}>
            {symptoms.map((x) => {
              const on = picked.includes(x.id);
              return (
                <Pressable key={x.id} style={[s.chip, on && s.chipActive]} onPress={() => toggleSym(x.id)}>
                  <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13 }}>{x.name}</Text>
                </Pressable>
              );
            })}
            {symptoms.length === 0 ? <Text style={s.muted}>Сначала заведи симптомы на экране «Симптомы».</Text> : null}
          </View>

          <Pressable style={[s.btn, { marginTop: 12 }]} onPress={createNow} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Начать инцидент{picked.length ? ` · ${picked.length} симпт.` : ''}</Text>}
          </Pressable>
          <Pressable style={[s.btnGhost, { marginTop: 8 }]} onPress={resetStart} disabled={busy}><Text>Отмена</Text></Pressable>
        </View>
      ) : null}

      {loading && items.length === 0 ? <ActivityIndicator /> : null}
      {!loading && items.length === 0 && !starting ? (
        <Text style={s.muted}>Пока нет инцидентов. «Кто-то заболел» — когда кто-то заболел.</Text>
      ) : null}

      {items.map((e) => {
        const act = e.status === 'active';
        return (
          <Pressable key={e.id} style={s.card} onPress={() => setOpened(e)}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={s.h2}>
                  {e.person?.name ?? 'Кто-то'}{e.diagnosis ? ` · ${e.diagnosis}` : ''}
                </Text>
                <Text style={s.muted}>
                  с {fmtDate(e.started_at)}{e.ended_at ? ` — ${fmtDate(e.ended_at)}` : ''}
                </Text>
              </View>
              <Text style={{ color: act ? colors.danger : colors.muted, fontWeight: '700', fontSize: 12 }}>
                {act ? 'активно' : 'закрыт'}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
