import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import type {
  Person, Episode, EpisodeSymptom, Symptom, SchemeItem, PackageRow, Avail,
} from '../types';
import { availFromStock, availRank, AVAIL_META, schemeItemLabel } from '../types';
import {
  listEpisodeSymptoms, addEpisodeSymptom, removeEpisodeSymptom,
  listSymptoms, addSymptom, listSchemes, listSchemeItems, listSchemeSymptoms,
  listPackages, finishEpisode,
} from '../lib/db';
import { s, colors } from '../theme';

function fmtDate(d: string | null): string {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return d;
  return `${day}.${m}.${y.slice(2)}`;
}

type SchemeBlock = { symptomIds: Set<string>; items: SchemeItem[] };

function Pill({ a }: { a: Avail }) {
  const m = AVAIL_META[a];
  return (
    <View style={{ backgroundColor: m.bg, borderColor: m.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
      <Text style={{ color: m.color, fontSize: 12, fontWeight: '600' }}>{m.label}</Text>
    </View>
  );
}

export default function EpisodeDetailScreen({
  me,
  episode,
  onClose,
}: {
  me: Person;
  episode: Episode;
  onClose: () => void;
}) {
  const [eps, setEps] = useState<EpisodeSymptom[]>([]);
  const [allSymptoms, setAllSymptoms] = useState<Symptom[]>([]);
  const [blocks, setBlocks] = useState<SchemeBlock[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [status, setStatus] = useState(episode.status);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [newSymptom, setNewSymptom] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [es, syms, schemes, pkgs] = await Promise.all([
        listEpisodeSymptoms(episode.id),
        listSymptoms(me.family_id),
        listSchemes(me.family_id, episode.person_id),
        listPackages(me.family_id),
      ]);
      setEps(es);
      setAllSymptoms(syms);
      setPackages(pkgs);
      const bl: SchemeBlock[] = [];
      for (const sc of schemes) {
        const [items, sc_syms] = await Promise.all([listSchemeItems(sc.id), listSchemeSymptoms(sc.id)]);
        bl.push({ symptomIds: new Set(sc_syms.map((x) => x.symptom.id)), items });
      }
      setBlocks(bl);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [episode.id, episode.person_id, me.family_id]);

  useEffect(() => {
    load();
  }, [load]);

  // Наличие из аптечки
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
  function itemAvail(it: SchemeItem): Avail | null {
    if (it.medicine_id) return medAvail.get(it.medicine_id) ?? 'no';
    if (it.equivalent_group_id) return groupAvail.get(it.equivalent_group_id) ?? 'no';
    return null;
  }
  function itemsForSymptom(symptomId: string): SchemeItem[] {
    const out: SchemeItem[] = [];
    const seen = new Set<string>();
    for (const b of blocks) {
      if (!b.symptomIds.has(symptomId)) continue;
      for (const it of b.items) {
        if (!seen.has(it.id)) {
          seen.add(it.id);
          out.push(it);
        }
      }
    }
    return out;
  }

  const inEpisode = new Set(eps.map((e) => e.symptom_id));
  const addable = allSymptoms.filter((sy) => !inEpisode.has(sy.id));

  async function addExisting(symptomId: string) {
    setBusy(true);
    setErr(null);
    try {
      await addEpisodeSymptom(me.family_id, episode.id, symptomId);
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function addNew() {
    const name = newSymptom.trim();
    if (!name) return;
    setBusy(true);
    setErr(null);
    try {
      const existing = allSymptoms.find((x) => x.name.toLowerCase() === name.toLowerCase());
      const sym = existing ?? (await addSymptom(me.family_id, name));
      if (!inEpisode.has(sym.id)) await addEpisodeSymptom(me.family_id, episode.id, sym.id);
      setNewSymptom('');
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeSym(id: string) {
    setBusy(true);
    try {
      await removeEpisodeSymptom(id);
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    try {
      await finishEpisode(episode.id);
      setStatus('finished');
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <Text style={s.h1}>{episode.person?.name ?? 'Эпизод'}</Text>
        <Pressable style={s.btnGhost} onPress={onClose}>
          <Text>Готово</Text>
        </Pressable>
      </View>
      <Text style={[s.muted, { marginBottom: 12 }]}>
        с {fmtDate(episode.started_at)}
        {episode.ended_at ? ` — ${fmtDate(episode.ended_at)}` : ''} · {status === 'active' ? 'активно' : 'закрыт'}
      </Text>

      {err ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{err}</Text> : null}
      {loading ? <ActivityIndicator /> : null}

      {eps.length === 0 && !loading ? (
        <Text style={s.muted}>Пока не отмечено симптомов. Добавь ниже, что происходит.</Text>
      ) : null}

      {eps.map((es) => {
        const name = es.symptom?.name ?? 'Симптом';
        const items = es.symptom ? itemsForSymptom(es.symptom.id) : [];
        return (
          <View key={es.id} style={s.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={s.h2}>{name}</Text>
                {es.appeared_at ? <Text style={s.muted}>с {fmtDate(es.appeared_at)}</Text> : null}
              </View>
              <Pressable onPress={() => removeSym(es.id)} disabled={busy}>
                <Text style={{ color: colors.muted }}>убрать</Text>
              </Pressable>
            </View>

            <Text style={[s.muted, { marginTop: 8, marginBottom: 2 }]}>Наша схема · опыт, не назначение</Text>
            {items.length === 0 ? (
              <Text style={s.muted}>Схемы для «{name}» пока нет — можно завести во вкладке «Схемы».</Text>
            ) : (
              items.map((it) => {
                const a = itemAvail(it);
                return (
                  <View
                    key={it.id}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#f2f2f1' }}
                  >
                    <Text style={{ flex: 1, color: colors.text, fontSize: 14 }}>
                      {a === null ? '• ' : ''}{schemeItemLabel(it)}
                      {it.note ? <Text style={s.muted}>  · {it.note}</Text> : null}
                    </Text>
                    {a ? <Pill a={a} /> : <Text style={{ color: colors.muted, fontSize: 12 }}>действие</Text>}
                  </View>
                );
              })
            )}
          </View>
        );
      })}

      <Text style={[s.h2, { marginTop: 16, marginBottom: 8 }]}>Что происходит</Text>
      {addable.length > 0 ? (
        <View style={s.row}>
          {addable.map((sy) => (
            <Pressable key={sy.id} onPress={() => addExisting(sy.id)} style={s.chip} disabled={busy}>
              <Text style={{ color: colors.text }}>+ {sy.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <TextInput
        style={[s.input, { marginTop: 8 }]}
        value={newSymptom}
        onChangeText={setNewSymptom}
        placeholder="…или новый симптом (например, «кашель»)"
        onSubmitEditing={addNew}
      />
      <Pressable style={s.btnGhost} onPress={addNew} disabled={busy}>
        <Text>Добавить симптом</Text>
      </Pressable>

      {status === 'active' ? (
        <Pressable style={[s.btn, { marginTop: 20 }]} onPress={finish} disabled={busy}>
          <Text style={s.btnText}>Завершить эпизод</Text>
        </Pressable>
      ) : null}
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}
