import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person, Scheme, SchemeItem, Symptom, PackageRow, Avail } from '../types';
import { availFromStock, availRank, AVAIL_META, schemeItemLabel } from '../types';
import {
  listFamilyMembers, listSchemes, createScheme,
  listSchemeItems, listSchemeSymptoms, listPackages,
} from '../lib/db';
import { s, colors } from '../theme';
import SchemeEditScreen from './SchemeEditScreen';

type SchemeFull = { scheme: Scheme; person: Person; items: SchemeItem[]; symptoms: Symptom[] };

function Pill({ a }: { a: Avail }) {
  const m = AVAIL_META[a];
  return (
    <View style={{ backgroundColor: m.bg, borderColor: m.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
      <Text style={{ color: m.color, fontSize: 12, fontWeight: '600' }}>{m.label}</Text>
    </View>
  );
}

export default function SchemesScreen({ me }: { me: Person }) {
  const [members, setMembers] = useState<Person[]>([]);
  const [filter, setFilter] = useState<string>(me.id); // person id or 'all'
  const [data, setData] = useState<SchemeFull[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Scheme | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [mem, pkgs] = await Promise.all([listFamilyMembers(me.family_id), listPackages(me.family_id)]);
      setMembers(mem);
      setPackages(pkgs);
      const targets = filter === 'all' ? mem : mem.filter((p) => p.id === filter);
      const out: SchemeFull[] = [];
      for (const person of targets) {
        const schemes = await listSchemes(me.family_id, person.id);
        for (const sc of schemes) {
          const [items, syms] = await Promise.all([listSchemeItems(sc.id), listSchemeSymptoms(sc.id)]);
          out.push({ scheme: sc, person, items, symptoms: syms.map((x) => x.symptom) });
        }
      }
      setData(out);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id, filter]);

  useEffect(() => {
    load();
  }, [load]);

  // Наличие из аптечки
  const medAvail = new Map<string, Avail>();
  const groupAvail = new Map<string, Avail>();
  for (const pkg of packages) {
    const a = availFromStock(pkg.stock_state);
    const mid = pkg.medicine_id;
    if (mid && (!medAvail.has(mid) || availRank(a) > availRank(medAvail.get(mid)!))) medAvail.set(mid, a);
    const gid = pkg.medicine?.equivalent_group_id ?? null;
    if (gid && (!groupAvail.has(gid) || availRank(a) > availRank(groupAvail.get(gid)!))) groupAvail.set(gid, a);
  }

  function itemAvail(it: SchemeItem): Avail | null {
    if (it.medicine_id) return medAvail.get(it.medicine_id) ?? 'no';
    if (it.equivalent_group_id) return groupAvail.get(it.equivalent_group_id) ?? 'no';
    return null; // действие
  }

  async function create() {
    if (!newName.trim()) return;
    const personId = filter === 'all' ? me.id : filter;
    setErr(null);
    try {
      const sc = await createScheme(me.family_id, personId, newName.trim());
      setNewName('');
      await load();
      setEditing(sc);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    }
  }

  if (editing) {
    return <SchemeEditScreen me={me} scheme={editing} onClose={() => { setEditing(null); load(); }} />;
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <Text style={s.h1}>Схемы</Text>
      <Text style={[s.muted, { marginBottom: 10 }]}>Что обычно делаем. Наличие тянется из аптечки. Это не назначение врача.</Text>

      <View style={[s.row, { marginBottom: 12 }]}>
        <Pressable onPress={() => setFilter('all')} style={[s.chip, filter === 'all' && s.chipActive]}>
          <Text style={{ color: filter === 'all' ? '#fff' : colors.text }}>Все</Text>
        </Pressable>
        {members.map((p) => (
          <Pressable key={p.id} onPress={() => setFilter(p.id)} style={[s.chip, filter === p.id && s.chipActive]}>
            <Text style={{ color: filter === p.id ? '#fff' : colors.text }}>{p.name}</Text>
          </Pressable>
        ))}
      </View>

      {err ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{err}</Text> : null}
      {loading && data.length === 0 ? <ActivityIndicator /> : null}
      {!loading && data.length === 0 ? <Text style={s.muted}>Схем пока нет. Создай первую ниже.</Text> : null}

      {data.map(({ scheme, person, items, symptoms }) => {
        const withAvail = items.map((it) => ({ it, a: itemAvail(it) }));
        const needed = withAvail.filter((x) => x.a === 'no' || x.a === 'low');
        const hasStockItems = withAvail.some((x) => x.a !== null);
        return (
          <Pressable key={scheme.id} style={s.card} onPress={() => setEditing(scheme)}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[s.h2, { flex: 1 }]}>
                {scheme.name}
                {filter === 'all' ? <Text style={s.muted}>  · {person.name}</Text> : null}
              </Text>
              {hasStockItems ? (
                needed.length === 0 ? (
                  <Text style={{ color: AVAIL_META.yes.color, fontSize: 12, fontWeight: '700' }}>всё есть</Text>
                ) : (
                  <Text style={{ color: AVAIL_META.low.color, fontSize: 12, fontWeight: '700' }}>докупить {needed.length}</Text>
                )
              ) : null}
            </View>

            {symptoms.length > 0 ? (
              <Text style={[s.muted, { marginTop: 4 }]}>{symptoms.map((x) => x.name).join(' · ')}</Text>
            ) : null}

            <View style={{ marginTop: 8 }}>
              {withAvail.map(({ it, a }) => (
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
              ))}
              {items.length === 0 ? <Text style={s.muted}>Пунктов пока нет — открой и добавь.</Text> : null}
            </View>

            {needed.length > 0 ? (
              <Text style={{ marginTop: 8, fontSize: 13, color: colors.muted }}>
                Докупить: {needed.map((x) => schemeItemLabel(x.it)).join(', ')}
              </Text>
            ) : null}
          </Pressable>
        );
      })}

      <Text style={[s.h2, { marginTop: 12, marginBottom: 8 }]}>
        Новая схема{filter !== 'all' ? ` · ${members.find((p) => p.id === filter)?.name ?? ''}` : ''}
      </Text>
      <TextInput style={s.input} value={newName} onChangeText={setNewName} placeholder="Название (например, «Насморк»)" />
      <Pressable style={s.btn} onPress={create}>
        <Text style={s.btnText}>Создать</Text>
      </Pressable>
      <View style={{ height: 30 }} />
    </ScrollView>
  );
}
