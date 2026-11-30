import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person, Medicine, PackageRow } from '../types';
import {
  listMedicines, listPackages, listFamilyMembers, listSchemesAll, listUsageSince,
  listEpisodesSince, listPurchasesSince, countPrescriptions,
  type SchemeLite, type UsageRow, type EpisodeLite, type PurchaseLite,
} from '../lib/db';
import { computeAudit } from '../lib/audit';
import { s, colors } from '../theme';

const MONTHS_RU = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

function parseDate(v?: string | null): Date | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function monthKey(v: string): string { return String(v).slice(0, 7); } // YYYY-MM
function lastMonths(n: number): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push({ key: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`, label: MONTHS_RU[x.getMonth()] });
  }
  return out;
}
function isoDaysAgo(days: number): string {
  const d = new Date(); d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}
function rangeLabel(ms: { key: string; label: string }[]): string {
  if (ms.length === 0) return '';
  const a = ms[0], b = ms[ms.length - 1];
  const ya = a.key.slice(0, 4), yb = b.key.slice(0, 4);
  return ya === yb ? `${a.label}–${b.label} ${yb}` : `${a.label} ${ya} – ${b.label} ${yb}`;
}

export default function AnalyticsScreen({ me }: { me: Person }) {
  const [loading, setLoading] = useState(true);
  const [meds, setMeds] = useState<Medicine[]>([]);
  const [pkgs, setPkgs] = useState<PackageRow[]>([]);
  const [members, setMembers] = useState<Person[]>([]);
  const [schemes, setSchemes] = useState<SchemeLite[]>([]);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeLite[]>([]);
  const [purchases, setPurchases] = useState<PurchaseLite[]>([]);
  const [rx, setRx] = useState(0);
  const [usageAll, setUsageAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const since3 = isoDaysAgo(92);
    const since6 = isoDaysAgo(183);
    const [m, p, fam, sch, us, ep, pur, rxn] = await Promise.all([
      listMedicines(me.family_id).catch(() => [] as Medicine[]),
      listPackages(me.family_id).catch(() => [] as PackageRow[]),
      listFamilyMembers(me.family_id).catch(() => [] as Person[]),
      listSchemesAll(me.family_id).catch(() => [] as SchemeLite[]),
      listUsageSince(me.family_id, since3).catch(() => [] as UsageRow[]),
      listEpisodesSince(me.family_id, since6).catch(() => [] as EpisodeLite[]),
      listPurchasesSince(me.family_id, since6).catch(() => [] as PurchaseLite[]),
      countPrescriptions(me.family_id).catch(() => 0),
    ]);
    setMeds(m); setPkgs(p); setMembers(fam); setSchemes(sch);
    setUsage(us); setEpisodes(ep); setPurchases(pur); setRx(rxn);
    setLoading(false);
  }, [me.family_id]);

  useEffect(() => { load(); }, [load]);

  // ----- Аптечка в цифрах -----
  const osnovnoy = useMemo(() => meds.filter((x) => (x.kind ?? 'maintained') === 'maintained').length, [meds]);
  const ostatok = useMemo(() => meds.filter((x) => x.kind === 'leftover').length, [meds]);

  // ----- Доверие -----
  const trust = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const audit = computeAudit(meds, pkgs, today.toISOString().slice(0, 10));
    const need = new Set(audit.toCheck.map((c) => c.packageId));
    const universe = pkgs.filter((p) => p.kind === 'maintained' && p.stock_state !== 'empty');
    let expired = 0, toCheck = 0, stale = 0, ok = 0;
    for (const p of universe) {
      const exp = parseDate(p.expiry_date);
      const lc = parseDate(p.last_checked_at);
      const staleP = !!lc && (today.getTime() - lc.getTime()) / 86400000 > 180;
      if (exp && exp.getTime() < today.getTime()) expired++;
      else if (need.has(p.id)) toCheck++;
      else if (staleP) stale++;
      else ok++;
    }
    const total = universe.length || 1;
    return { total: universe.length, expired, toCheck, stale, ok, pct: Math.round((ok / total) * 100) };
  }, [meds, pkgs]);

  // ----- Часто используем (3 мес) -----
  const usageTop = useMemo(() => {
    const byMed = new Map<string, number>();
    for (const u of usage) byMed.set(u.medicine_id, (byMed.get(u.medicine_id) ?? 0) + 1);
    const nameById = new Map(meds.map((x) => [x.id, x.name] as const));
    const rows = Array.from(byMed.entries())
      .map(([id, n]) => ({ id, name: nameById.get(id) ?? 'Средство', n }))
      .sort((a, b) => b.n - a.n);
    return rows;
  }, [usage, meds]);
  const usageMax = usageTop[0]?.n ?? 1;

  // ----- Периоды (последние месяцы, с годом) -----
  const months = useMemo(() => lastMonths(6), []);
  const months3 = useMemo(() => lastMonths(3), []);
  const range6 = useMemo(() => rangeLabel(months), [months]);
  const range3 = useMemo(() => rangeLabel(months3), [months3]);

  // ----- Кто когда болел (6 мес) -----
  const illness = useMemo(() => {
    return members.map((person) => {
      const perMonth = months.map((mo) =>
        episodes.filter((e) => e.person_id === person.id && monthKey(e.started_at) === mo.key).length,
      );
      return { name: person.name, perMonth, total: perMonth.reduce((a, b) => a + b, 0) };
    });
  }, [members, episodes, months]);

  // ----- Схемы: как часто (прибл. по диагнозу+человеку) -----
  const schemeUse = useMemo(() => {
    return schemes.map((sc) => {
      const scName = (sc.name || '').toLowerCase();
      const person = (sc.person?.name || '').toLowerCase();
      const n = episodes.filter((e) => {
        const pn = (e.person?.name || '').toLowerCase();
        const dia = (e.diagnosis || '').toLowerCase();
        const personOk = !person || pn === person;
        const diaOk = !!dia && (dia.includes(scName) || (!!scName && scName.includes(dia)));
        return personOk && diaOk;
      }).length;
      return { id: sc.id, name: sc.name, person: sc.person?.name ?? null, n };
    }).sort((a, b) => b.n - a.n);
  }, [schemes, episodes]);
  const schemeMax = schemeUse[0]?.n ?? 1;

  // ----- Затраты (6 мес) -----
  const spend = useMemo(() => {
    const byMonth = new Map<string, number>();
    for (const p of purchases) byMonth.set(monthKey(p.purchased_at), (byMonth.get(monthKey(p.purchased_at)) ?? 0) + (p.total_price ?? 0));
    const arr = months.map((mo) => ({ label: mo.label, v: Math.round(byMonth.get(mo.key) ?? 0) }));
    const max = Math.max(1, ...arr.map((x) => x.v));
    const total = arr.reduce((a, b) => a + b.v, 0);
    return { arr, max, total };
  }, [purchases, months]);

  if (loading) {
    return <View style={[s.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={colors.primary} /></View>;
  }

  const usageShown = usageAll ? usageTop : usageTop.slice(0, 6);

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primary} />}
    >
      <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, marginBottom: 12 }}>Аналитика</Text>

      {/* В ЦИФРАХ */}
      <Sect title="Аптечка в цифрах" />
      <View style={{ flexDirection: 'row', gap: 9 }}>
        <Tile v={osnovnoy} k="Основной запас" />
        <Tile v={ostatok} k="Остаток от лечения" />
        <Tile v={schemes.length} k="Схемы лечения" />
      </View>

      {/* ДОВЕРИЕ */}
      <Sect title="Насколько можно доверять аптечке" />
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Text style={{ fontSize: 34, fontWeight: '800', color: colors.primaryDark }}>{trust.pct}%</Text>
          <Text style={{ flex: 1, fontSize: 12.5, color: colors.muted, lineHeight: 18 }}>
            {trust.total === 0 ? 'Нет упаковок для оценки.' : `В порядке и в сроке. ${trust.toCheck + trust.expired + trust.stale} требуют внимания.`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', height: 11, borderRadius: 6, overflow: 'hidden', marginTop: 12 }}>
          <Seg n={trust.ok} total={trust.total} color={colors.primary} />
          <Seg n={trust.toCheck} total={trust.total} color="#c98a2f" />
          <Seg n={trust.expired} total={trust.total} color={colors.danger} />
          <Seg n={trust.stale} total={trust.total} color="#b9c6c0" />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
          <Brk color={colors.primary} label="в порядке" n={trust.ok} />
          <Brk color="#c98a2f" label="надо проверить" n={trust.toCheck} />
          <Brk color={colors.danger} label="просрочено" n={trust.expired} />
          <Brk color="#b9c6c0" label="давно не проверяли" n={trust.stale} />
        </View>
      </View>

      {/* ЧАСТО ИСПОЛЬЗУЕМ */}
      <Sect title="Часто используем" per={range3} />
      <View style={card}>
        {usageTop.length === 0 ? (
          <Text style={s.muted}>Пока нет отметок «Использовал».</Text>
        ) : (
          <>
            {usageShown.map((r) => <Bar key={r.id} name={r.name} n={r.n} pct={Math.round((r.n / usageMax) * 100)} color={colors.primary} />)}
            {usageTop.length > 6 ? (
              <Pressable onPress={() => setUsageAll((v) => !v)} style={{ marginTop: 10, alignItems: 'center' }}>
                <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 12.5 }}>{usageAll ? 'Свернуть ▴' : `Показать все (${usageTop.length}) ▾`}</Text>
              </Pressable>
            ) : null}
            <Text style={sub}>Сколько раз применяли (по отметкам «Использовал»).</Text>
          </>
        )}
      </View>

      {/* КТО КОГДА БОЛЕЛ */}
      <Sect title="Кто когда болел" per={range6} />
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 4, marginBottom: 6 }}>
          <View style={{ width: 52 }} />
          {months.map((mo) => <Text key={mo.key} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: colors.muted }}>{mo.label}</Text>)}
          <Text style={{ width: 40, textAlign: 'center', fontSize: 10, color: colors.muted }}>всего</Text>
        </View>
        {illness.length === 0 ? (
          <Text style={s.muted}>Нет данных о болезнях.</Text>
        ) : illness.map((row) => (
          <View key={row.name} style={{ flexDirection: 'row', gap: 4, alignItems: 'center', marginBottom: 5 }}>
            <Text style={{ width: 52, fontSize: 12.5, color: colors.text }} numberOfLines={1}>{row.name}</Text>
            {row.perMonth.map((c, i) => (
              <View key={i} style={{ flex: 1, height: 26, borderRadius: 6, backgroundColor: cellColor(c), alignItems: 'center', justifyContent: 'center' }}>
                {c > 0 ? <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{c}</Text> : null}
              </View>
            ))}
            <Text style={{ width: 40, textAlign: 'center', fontSize: 13, fontWeight: '800', color: colors.text }}>{row.total}</Text>
          </View>
        ))}
        <Text style={sub}>Число в клетке — сколько раз болел за месяц (темнее — больше).</Text>
      </View>

      {/* СХЕМЫ */}
      <Sect title="Схемы лечения — как часто" per={range6} />
      <View style={card}>
        {schemeUse.length === 0 ? (
          <Text style={s.muted}>Схемы ещё не заведены.</Text>
        ) : (
          <>
            {schemeUse.map((r) => (
              <Bar key={r.id} name={`${r.name}${r.person ? ` · ${r.person}` : ''}`} n={r.n} pct={Math.round((r.n / schemeMax) * 100)} color="#3f7fbf" />
            ))}
            <Text style={[sub, { color: '#3a5573' }]}>Прибл.: по диагнозу. Точно — когда при болезни будем отмечать схему (свяжем эпизод со схемой).</Text>
          </>
        )}
      </View>

      {/* ЗАТРАТЫ */}
      <Sect title="Затраты на лекарства" per={range6} />
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 108 }}>
          {spend.arr.map((mo, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
              {mo.v > 0 ? <Text style={{ fontSize: 9, color: colors.muted, marginBottom: 3 }} numberOfLines={1}>{mo.v}</Text> : null}
              <View style={{ width: '70%', height: mo.v > 0 ? Math.max(4, Math.round((mo.v / spend.max) * 86)) : 0, backgroundColor: colors.primary, borderRadius: 5 }} />
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 5 }}>
          {spend.arr.map((mo, i) => (
            <Text key={i} style={{ flex: 1, textAlign: 'center', fontSize: 9.5, color: colors.muted }}>{mo.label}</Text>
          ))}
        </View>
        <Text style={sub}>₽ по месяцам · всего {spend.total} ₽</Text>
      </View>

      {/* НАЗНАЧЕНИЯ */}
      <Sect title="Назначения врача" />
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>Всего назначений</Text>
            <Text style={sub}>Функционал (фото/файл к лечению) — в планах.</Text>
          </View>
          <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text }}>{rx}</Text>
        </View>
      </View>
    </ScrollView>
  );
}

function cellColor(c: number): string {
  if (c <= 0) return '#eef2f0';
  if (c === 1) return '#8fcdb6';
  if (c === 2) return colors.primary;
  return colors.primaryDark;
}

function Sect({ title, per }: { title: string; per?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 16, marginBottom: 8, marginHorizontal: 2 }}>
      <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.primaryDark, letterSpacing: 0.4 }}>{title.toUpperCase()}</Text>
      {per ? <Text style={{ marginLeft: 'auto', fontSize: 10, fontWeight: '700', color: colors.muted }}>{per}</Text> : null}
    </View>
  );
}
function Tile({ v, k }: { v: number; k: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#f6faf8', borderWidth: 1, borderColor: '#e4eee9', borderRadius: 13, padding: 11, alignItems: 'center' }}>
      <Text style={{ fontSize: 21, fontWeight: '800', color: colors.text }}>{v}</Text>
      <Text style={{ fontSize: 10.5, color: colors.muted, marginTop: 3, textAlign: 'center' }}>{k}</Text>
    </View>
  );
}
function Seg({ n, total, color }: { n: number; total: number; color: string }) {
  const w = total > 0 ? (n / total) * 100 : 0;
  if (w <= 0) return null;
  return <View style={{ width: `${w}%`, backgroundColor: color }} />;
}
function Brk({ color, label, n }: { color: string; label: string; n: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color }} />
      <Text style={{ fontSize: 11.5, color: '#46564f' }}>{label} · {n}</Text>
    </View>
  );
}
function Bar({ name, n, pct, color }: { name: string; n: number; pct: number; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 9 }}>
      <Text style={{ width: 96, fontSize: 12.5, color: colors.text }} numberOfLines={1}>{name}</Text>
      <View style={{ flex: 1, backgroundColor: '#eef2f0', borderRadius: 6, height: 14, overflow: 'hidden' }}>
        <View style={{ width: `${Math.max(3, pct)}%`, height: '100%', backgroundColor: color, borderRadius: 6 }} />
      </View>
      <Text style={{ width: 22, textAlign: 'right', fontSize: 12, fontWeight: '700', color: colors.text }}>{n}</Text>
    </View>
  );
}

const card = { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 10 };
const sub = { fontSize: 10.5, color: colors.muted, marginTop: 8, lineHeight: 15 };
