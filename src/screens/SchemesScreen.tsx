import { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person, Scheme } from '../types';
import { audienceScopeLabel } from '../types';
import { listFamilyMembers } from '../lib/db';
import { listSchemesV2, deleteSchemeV2 } from '../lib/schemes';
import { s, colors } from '../theme';
import { confirmAsync, notify } from '../lib/ui';
import SchemeWizardScreen from './SchemeWizardScreen';
import SchemeSummaryScreen from './SchemeSummaryScreen';

const shadow = {
  shadowColor: '#1f3c30',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
};

export default function SchemesScreen({ me, onOpenEpisodes }: { me: Person; onOpenEpisodes?: () => void }) {
  const [members, setMembers] = useState<Person[]>([]);
  const [filter, setFilter] = useState<string>(me.id); // person id or 'all'
  const [schemes, setSchemes] = useState<Scheme[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [wizard, setWizard] = useState(false);
  const [viewing, setViewing] = useState<Scheme | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [mem, sch] = await Promise.all([
        listFamilyMembers(me.family_id),
        listSchemesV2(me.family_id),
      ]);
      setMembers(mem);
      setSchemes(sch);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => {
    load();
  }, [load]);

  const memberById = new Map(members.map((p) => [p.id, p] as const));
  function schemeMatchesPerson(sc: Scheme, personId: string): boolean {
    const p = memberById.get(personId);
    const scope = sc.audience_scope ?? 'all';
    if (scope === 'adults') return p?.type === 'adult';
    if (scope === 'children') return p?.type === 'child';
    if (scope === 'personal') return (sc.persons ?? []).some((x) => x.id === personId);
    return true; // all
  }
  const visible = filter === 'all' ? schemes : schemes.filter((sc) => schemeMatchesPerson(sc, filter));

  async function askDelete(sc: Scheme) {
    const ok = await confirmAsync(`Удалить «${sc.name}» со всеми ветками и условиями?`, 'Удалить схему?');
    if (ok) doDelete(sc.id);
  }
  async function doDelete(id: string) {
    try {
      await deleteSchemeV2(id);
      await load();
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    }
  }

  if (wizard) {
    return (
      <SchemeWizardScreen
        me={me}
        onClose={() => { setWizard(false); load(); }}
      />
    );
  }

  if (viewing) {
    return (
      <SchemeSummaryScreen
        me={me}
        scheme={viewing}
        personName={audienceScopeLabel(viewing.audience_scope, viewing.persons)}
        onClose={() => { setViewing(null); load(); }}
      />
    );
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <Text style={s.h1}>Схемы</Text>
      <Text style={[s.muted, { marginBottom: 10 }]}>Наборы правил «что обычно делаем» по состоянию симптомов. Не назначение врача.</Text>

      {onOpenEpisodes ? (
        <Pressable
          onPress={onOpenEpisodes}
          style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, marginBottom: 12 }}
        >
          <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }}>🤒  Эпизоды — кто когда болел</Text>
          <Text style={{ color: colors.muted, fontSize: 18 }}>›</Text>
        </Pressable>
      ) : null}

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

      <Pressable style={[s.btn, { marginBottom: 14 }]} onPress={() => setWizard(true)}>
        <Text style={s.btnText}>＋ Собрать схему (мастер)</Text>
      </Pressable>

      {err ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{err}</Text> : null}
      {loading && visible.length === 0 ? <ActivityIndicator /> : null}
      {!loading && visible.length === 0 ? (
        <Text style={s.muted}>
          {schemes.length === 0 ? 'Схем пока нет. Нажми «Собрать схему (мастер)» и пройди шаги.' : 'Для этого фильтра схем нет.'}
        </Text>
      ) : null}

      {visible.map((sc) => (
        <Pressable key={sc.id} style={[s.card, shadow]} onPress={() => setViewing(sc)}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={[s.h2]}>{sc.name}</Text>
              <Text style={[s.muted, { marginTop: 2, fontSize: 12 }]}>для: {audienceScopeLabel(sc.audience_scope, sc.persons)}</Text>
            </View>
            <Pressable onPress={() => askDelete(sc)} style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
              <Text style={{ color: colors.danger, fontSize: 18 }}>✕</Text>
            </Pressable>
          </View>
        </Pressable>
      ))}

      <View style={{ height: 30 }} />
    </ScrollView>
  );
}
