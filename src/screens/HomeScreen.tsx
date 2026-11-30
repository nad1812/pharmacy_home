import { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, RefreshControl } from 'react-native';
import type { Person, Episode, FamilyOverview } from '../types';
import { familyOverview, listActiveEpisodes, listFamilyMembers, notReadySchemes, listMedicines, listPackages, type NotReadyScheme } from '../lib/db';
import { computeAudit } from '../lib/audit';
import { s, colors } from '../theme';

function fmtDate(d: string): string {
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return d;
  return `${day}.${m}.${y.slice(2)}`;
}

const shadow = {
  shadowColor: '#1f3c30',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
};

export default function HomeScreen({
  me,
  onNewEpisode,
  onAddMedicine,
  onOpenPurchase,
  onOpenPharmacy,
  onOpenSchemes,
  onOpenEpisodes,
  onOpenFamily,
  onOpenSymptoms,
}: {
  me: Person;
  onNewEpisode: () => void;
  onAddMedicine: () => void;
  onOpenPurchase: () => void;
  onOpenPharmacy: () => void;
  onOpenSchemes: () => void;
  onOpenEpisodes: () => void;
  onOpenFamily: () => void;
  onOpenSymptoms: () => void;
}) {
  const [ov, setOv] = useState<FamilyOverview | null>(null);
  const [active, setActive] = useState<Episode[]>([]);
  const [notReady, setNotReady] = useState<NotReadyScheme[]>([]);
  const [members, setMembers] = useState<Person[]>([]);
  const [buy, setBuy] = useState(0);
  const [check, setCheck] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [o, a, m, nr, meds, pkgs] = await Promise.all([
        familyOverview(me.family_id),
        listActiveEpisodes(me.family_id),
        listFamilyMembers(me.family_id),
        notReadySchemes(me.family_id).catch(() => [] as NotReadyScheme[]),
        listMedicines(me.family_id).catch(() => []),
        listPackages(me.family_id).catch(() => []),
      ]);
      setOv(o);
      setActive(a);
      setMembers(m);
      setNotReady(nr);
      const au = computeAudit(meds, pkgs, new Date().toISOString().slice(0, 10));
      setBuy(au.toBuy.length);
      setCheck(au.toCheck.length);
    } catch {
      // тихо — главная не должна падать из-за одной таблицы
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => {
    load();
  }, [load]);

  const names = members.map((x) => x.name).join(' · ') || 'семья';
  const toBuy = buy;
  const initial = (me.name || '?').trim().charAt(0).toUpperCase();

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 18, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primary} />}
    >
      {/* Шапка */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 18 }}>
        <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700', marginTop: -2 }}>＋</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 12, color: colors.muted }}>Домашняя аптечка</Text>
          <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text }}>Главная</Text>
        </View>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#d9ece3', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.primaryDark, fontWeight: '700' }}>{initial}</Text>
        </View>
      </View>

      {/* Постоянный запас */}
      <Text style={sh}>Постоянный запас</Text>
      <View style={[s.card, shadow]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>Лекарства</Text>
            <Text style={{ fontSize: 12, color: colors.muted, marginTop: 3 }}>
              {ov ? `${ov.medicines} всего` : ' '}
            </Text>
          </View>
          {toBuy > 0 ? <Pill kind="warn" text={`докупить ${toBuy}`} /> : <Pill kind="ok" text="всё есть" />}
        </View>

        {toBuy > 0 ? (
          <Pressable onPress={onOpenPurchase} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 12, backgroundColor: '#fbf5ec', borderColor: '#f0dcbc', borderWidth: 1, borderRadius: 12, padding: 12 }}>
            <Text style={{ color: colors.warn, fontWeight: '700', flex: 1 }}>🔴  Надо докупить</Text>
            <Text style={{ color: colors.warn, fontWeight: '800' }}>{toBuy} →</Text>
          </Pressable>
        ) : null}

        {check > 0 ? (
          <Pressable onPress={onOpenPharmacy} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 8, backgroundColor: '#eef5f1', borderColor: '#cfe0d8', borderWidth: 1, borderRadius: 12, padding: 12 }}>
            <Text style={{ color: colors.primaryDark, fontWeight: '700', flex: 1 }}>🔎  Надо проверить</Text>
            <Text style={{ color: colors.primaryDark, fontWeight: '800' }}>{check} →</Text>
          </Pressable>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          <Pressable style={[s.btn, { flex: 1 }]} onPress={onOpenPurchase}>
            <Text style={s.btnText}>🛒 Покупка</Text>
          </Pressable>
          <Pressable style={[s.btnGhost, { flex: 1, alignItems: 'center' }]} onPress={onOpenPharmacy}>
            <Text style={{ color: colors.text, fontWeight: '600' }}>Аптечка</Text>
          </Pressable>
        </View>
      </View>

      {/* Где не готовы к лечению */}
      <Text style={[sh, { marginTop: 20 }]}>Где не готовы к лечению</Text>
      <View style={[s.card, shadow]}>
        {notReady.length === 0 ? (
          <Text style={s.muted}>Всё готово — по всем схемам есть чем лечить.</Text>
        ) : (
          notReady.map((n) => (
            <View key={n.schemeId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>{n.name} · {n.personName}</Text>
                <Text style={{ fontSize: 12, color: colors.muted, marginTop: 3 }}>не хватает: {n.needed.join(', ')}</Text>
              </View>
              <Pill kind="warn" text={`докупить ${n.needed.length}`} />
            </View>
          ))
        )}
        <Pressable onPress={onOpenSchemes} style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#eef4f1', alignItems: 'center' }}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Посмотреть все схемы →</Text>
        </Pressable>
      </View>

      {/* Сейчас лечимся */}
      <Text style={[sh, { marginTop: 20 }]}>Сейчас лечимся</Text>
      {active.length === 0 ? (
        <View style={[s.card, shadow]}>
          <Text style={s.muted}>Сейчас никто не болеет.</Text>
        </View>
      ) : (
        active.map((e) => (
          <Pressable key={e.id} style={[s.card, shadow]} onPress={onOpenEpisodes}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#dcefe7', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.primaryDark, fontWeight: '700' }}>{(e.person?.name ?? '?').charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{e.person?.name ?? 'Кто-то'}{e.diagnosis ? ` · ${e.diagnosis}` : ''}</Text>
                <Text style={s.muted}>с {fmtDate(e.started_at)}</Text>
              </View>
              <Pill kind="warn" text="активно" />
            </View>
          </Pressable>
        ))
      )}

      {/* Действия */}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
        <Pressable style={act} onPress={onAddMedicine}>
          <Text style={{ fontWeight: '600', color: '#46564f', fontSize: 13 }}>＋ Завести лекарство</Text>
        </Pressable>
        <Pressable style={act} onPress={onNewEpisode}>
          <Text style={{ fontWeight: '600', color: '#46564f', fontSize: 13 }}>Кто-то заболел</Text>
        </Pressable>
      </View>

      {/* Кто дома */}
      <Text style={[sh, { marginTop: 20 }]}>Кто дома</Text>
      <Pressable style={[s.card, shadow]} onPress={onOpenFamily}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>{names}</Text>
            <Text style={s.muted}>профили семьи и их схемы</Text>
          </View>
          <Text style={{ color: colors.muted, fontSize: 20 }}>›</Text>
        </View>
      </Pressable>

      <Pressable style={{ paddingVertical: 10, alignItems: 'center' }} onPress={onOpenSymptoms}>
        <Text style={{ color: colors.primary, fontWeight: '600' }}>Справочник симптомов</Text>
      </Pressable>
    </ScrollView>
  );
}

function Pill({ kind, text }: { kind: 'ok' | 'warn'; text: string }) {
  const m =
    kind === 'ok'
      ? { color: '#2f7d61', bg: '#e6f4ee', bd: '#c5e6d8' }
      : { color: '#a15c1e', bg: '#fbf0e0', bd: '#f0dcbc' };
  return (
    <View style={{ backgroundColor: m.bg, borderColor: m.bd, borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 4 }}>
      <Text style={{ color: m.color, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

const sh = { fontSize: 18, fontWeight: '600' as const, color: colors.text, marginBottom: 10 };
const act = {
  flex: 1,
  alignItems: 'center' as const,
  borderWidth: 1,
  borderColor: colors.border,
  backgroundColor: '#fff',
  borderRadius: 14,
  paddingVertical: 16,
  paddingHorizontal: 8,
};
