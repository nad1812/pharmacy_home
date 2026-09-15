import { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person, Episode } from '../types';
import { listEpisodes, listFamilyMembers, createEpisode } from '../lib/db';
import { s, colors } from '../theme';
import EpisodeDetailScreen from './EpisodeDetailScreen';

function fmtDate(d: string): string {
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return d;
  return `${day}.${m}.${y.slice(2)}`;
}

export default function EpisodesTab({
  me,
  autoStart = false,
  onAutoStartHandled,
}: {
  me: Person;
  autoStart?: boolean;
  onAutoStartHandled?: () => void;
}) {
  const [items, setItems] = useState<Episode[]>([]);
  const [members, setMembers] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState<Episode | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [eps, mem] = await Promise.all([listEpisodes(me.family_id), listFamilyMembers(me.family_id)]);
      setItems(eps);
      setMembers(mem);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (autoStart) {
      setStarting(true);
      onAutoStartHandled?.();
    }
  }, [autoStart, onAutoStartHandled]);

  async function start(personId: string) {
    setBusy(true);
    setErr(null);
    try {
      const id = await createEpisode(me.family_id, personId);
      setStarting(false);
      await load();
      const person = members.find((p) => p.id === personId) ?? null;
      setOpened({
        id,
        person_id: personId,
        started_at: new Date().toISOString().slice(0, 10),
        ended_at: null,
        status: 'active',
        diagnosis: null,
        person: person ? { name: person.name } : null,
      });
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  if (opened) {
    return (
      <EpisodeDetailScreen
        me={me}
        episode={opened}
        onClose={() => {
          setOpened(null);
          load();
        }}
      />
    );
  }

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.pad}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={s.h1}>Эпизоды</Text>
        {!starting ? (
          <Pressable style={[s.btn, { paddingHorizontal: 14, paddingVertical: 8 }]} onPress={() => setStarting(true)}>
            <Text style={s.btnText}>＋ Начать</Text>
          </Pressable>
        ) : null}
      </View>

      {err ? <Text style={{ color: colors.danger, marginBottom: 10 }}>{err}</Text> : null}

      {starting ? (
        <View style={s.card}>
          <Text style={[s.h2, { marginBottom: 8 }]}>Кто заболел?</Text>
          <View style={s.row}>
            {members.map((p) => (
              <Pressable key={p.id} style={s.chip} onPress={() => start(p.id)} disabled={busy}>
                <Text style={{ color: colors.text }}>{p.name}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={[s.btnGhost, { marginTop: 10 }]} onPress={() => setStarting(false)} disabled={busy}>
            <Text>Отмена</Text>
          </Pressable>
        </View>
      ) : null}

      {loading && items.length === 0 ? <ActivityIndicator /> : null}
      {!loading && items.length === 0 && !starting ? (
        <Text style={s.muted}>Пока нет эпизодов. «Начать» — когда кто-то заболел.</Text>
      ) : null}

      {items.map((e) => {
        const act = e.status === 'active';
        return (
          <Pressable key={e.id} style={s.card} onPress={() => setOpened(e)}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={s.h2}>
                  {e.person?.name ?? 'Кто-то'}
                  {e.diagnosis ? ` · ${e.diagnosis}` : ''}
                </Text>
                <Text style={s.muted}>
                  с {fmtDate(e.started_at)}
                  {e.ended_at ? ` — ${fmtDate(e.ended_at)}` : ''}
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
