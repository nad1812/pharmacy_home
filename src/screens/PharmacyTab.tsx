import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, Alert, RefreshControl } from 'react-native';
import type { Person, PackageRow, StockState, Medicine, MedicineCategory, PackageKind, MedicineSection } from '../types';
import { STOCK_STATES, stockMeta, audienceLabel, sectionLabel, SECTION_OPTIONS, KIND_OPTIONS } from '../types';
import {
  listPackages, listMedicines, listCategories,
  setPackageState, setPackageKind, setMedicineSection, setMedicineCategories, recordUsage,
} from '../lib/db';
import { computeAudit, buyReasonLabel, checkReasonLabel } from '../lib/audit';
import { s, colors } from '../theme';
import CategoriesScreen from './CategoriesScreen';
import MedicineCardScreen from './MedicineCardScreen';
import PurchaseScreen from './PurchaseScreen';

type View2 = 'stock' | 'catalog';
type Open = { id: string; mode: 'edit' } | null;
type Agg = { medId: string; med: Medicine | null; pkgs: PackageRow[]; rep: PackageRow };
type CatGroup = { id: string; name: string; items: Agg[] };

const NONE = '__none__';
const DOWN: StockState[] = ['new', 'plenty', 'normal', 'low', 'empty'];
function rank(st: StockState) { return DOWN.indexOf(st); }
function nextDown(st: StockState): StockState { const i = DOWN.indexOf(st); return i < 0 ? 'low' : DOWN[Math.min(i + 1, DOWN.length - 1)]; }

const shadow = {
  shadowColor: '#1f3c30', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 2,
};

function fmtDate(d: string | null | undefined): string {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return d;
  return `${day}.${m}.${y.slice(2)}`;
}

function medCats(m: Medicine | null | undefined): { id: string; name: string }[] {
  return m?.categories ?? [];
}
function primaryOf(m: Medicine | null | undefined): { id: string; name: string } {
  const cats = medCats(m);
  if (m?.primary_category_id) {
    const c = cats.find((x) => x.id === m.primary_category_id);
    if (c) return c;
  }
  return cats[0] ?? { id: NONE, name: 'Без категории' };
}

function aggregate(list: PackageRow[]): Agg[] {
  const byMed = new Map<string, PackageRow[]>();
  for (const p of list) {
    const k = p.medicine_id || p.id;
    if (!byMed.has(k)) byMed.set(k, []);
    byMed.get(k)!.push(p);
  }
  const out: Agg[] = [];
  byMed.forEach((pkgs, medId) => {
    const rep = pkgs.reduce((a, b) => (rank(b.stock_state) > rank(a.stock_state) ? b : a), pkgs[0]);
    out.push({ medId, med: rep.medicine, pkgs, rep });
  });
  return out;
}

function aggMatches(a: Agg, q: string, sel: Set<string>): boolean {
  if (q) {
    const n = (a.med?.name ?? '').toLowerCase();
    if (!n.includes(q)) return false;
  }
  if (sel.size > 0) {
    const cats = medCats(a.med);
    if (!cats.some((c) => sel.has(c.id))) return false;
  }
  return true;
}

function groupByPrimary(aggs: Agg[]): CatGroup[] {
  const map = new Map<string, CatGroup>();
  for (const a of aggs) {
    const p = primaryOf(a.med);
    if (!map.has(p.id)) map.set(p.id, { id: p.id, name: p.name, items: [] });
    map.get(p.id)!.items.push(a);
  }
  const groups = Array.from(map.values());
  for (const g of groups) g.items.sort((x, y) => (x.med?.name ?? '').localeCompare(y.med?.name ?? ''));
  groups.sort((a, b) => {
    if (a.id === NONE) return 1;
    if (b.id === NONE) return -1;
    return a.name.localeCompare(b.name);
  });
  return groups;
}

export default function PharmacyTab({
  me,
  autoAdd = false,
  onAutoAddHandled,
  autoBuy = false,
  onAutoBuyHandled,
}: {
  me: Person;
  autoAdd?: boolean;
  onAutoAddHandled?: () => void;
  autoBuy?: boolean;
  onAutoBuyHandled?: () => void;
}) {
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [categories, setCategories] = useState<MedicineCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [view, setView] = useState<View2>('stock');
  const [catSel, setCatSel] = useState<Set<string>>(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  const [stockOpen, setStockOpen] = useState(true);
  const [leftoverOpen, setLeftoverOpen] = useState(true);
  const [open, setOpen] = useState<Open>(null);
  const [cardMedId, setCardMedId] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, m, c] = await Promise.all([
        listPackages(me.family_id),
        listMedicines(me.family_id),
        listCategories(me.family_id).catch(() => [] as MedicineCategory[]),
      ]);
      setPackages(p);
      setMedicines(m);
      setCategories(c);
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (autoAdd) { setAdding(true); onAutoAddHandled?.(); }
  }, [autoAdd, onAutoAddHandled]);
  useEffect(() => {
    if (autoBuy) { setBuying(true); onAutoBuyHandled?.(); }
  }, [autoBuy, onAutoBuyHandled]);

  const kindsByMedicine = useMemo(() => {
    const map = new Map<string, Set<PackageKind>>();
    for (const p of packages) {
      if (!p.medicine_id) continue;
      if (!map.has(p.medicine_id)) map.set(p.medicine_id, new Set());
      map.get(p.medicine_id)!.add(p.kind);
    }
    return map;
  }, [packages]);

  const maintained = useMemo(() => packages.filter((p) => p.kind === 'maintained'), [packages]);
  const leftover = useMemo(() => packages.filter((p) => p.kind === 'leftover'), [packages]);
  const todayISO = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const audit = useMemo(() => computeAudit(medicines, packages, todayISO), [medicines, packages, todayISO]);

  const q = query.trim().toLowerCase();
  const stockGroups = useMemo(
    () => groupByPrimary(aggregate(maintained).filter((a) => aggMatches(a, q, catSel))),
    [maintained, q, catSel],
  );
  const leftoverGroups = useMemo(
    () => groupByPrimary(aggregate(leftover).filter((a) => aggMatches(a, q, catSel))),
    [leftover, q, catSel],
  );
  const catalogMeds = useMemo(() => {
    return medicines
      .filter((m) => (q ? (m.name ?? '').toLowerCase().includes(q) : true))
      .filter((m) => (catSel.size ? medCats(m).some((c) => catSel.has(c.id)) : true));
  }, [medicines, q, catSel]);

  async function changeState(pkg: PackageRow, st: StockState) {
    try { await setPackageState(me.family_id, pkg.id, st); await load(); }
    catch (e: any) { Alert.alert('Ошибка', e?.message ?? String(e)); }
  }
  function tapDown(rep: PackageRow) {
    const n = nextDown(rep.stock_state);
    if (n !== rep.stock_state) changeState(rep, n);
  }
  async function useIt(pkg: PackageRow) {
    try {
      await recordUsage(me.family_id, me.id, pkg, null);
      Alert.alert('Использование отмечено', 'Как теперь запас?', [
        { text: 'Нормально', onPress: () => changeState(pkg, 'normal') },
        { text: 'Мало', onPress: () => changeState(pkg, 'low') },
        { text: 'Закончилось', onPress: () => changeState(pkg, 'empty') },
        { text: 'Позже', style: 'cancel' },
      ]);
    } catch (e: any) { Alert.alert('Ошибка', e?.message ?? String(e)); }
  }
  async function reclassKind(pkg: PackageRow, kind: PackageKind) {
    try { await setPackageKind(pkg.id, kind); await load(); } catch (e: any) { Alert.alert('Ошибка', e?.message ?? String(e)); }
  }
  async function reclassSection(pkg: PackageRow, section: MedicineSection) {
    if (!pkg.medicine_id) return;
    try { await setMedicineSection(pkg.medicine_id, section); await load(); } catch (e: any) { Alert.alert('Ошибка', e?.message ?? String(e)); }
  }
  async function toggleCategory(pkg: PackageRow, catId: string) {
    if (!pkg.medicine_id) return;
    const cur = medCats(pkg.medicine).map((c) => c.id);
    const next = cur.includes(catId) ? cur.filter((x) => x !== catId) : [...cur, catId];
    try { await setMedicineCategories(me.family_id, pkg.medicine_id, next); await load(); } catch (e: any) { Alert.alert('Ошибка', e?.message ?? String(e)); }
  }
  function toggleSel(id: string) {
    setCatSel((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }
  function formPurchase() {
    setBuying(true);
  }

  if (cardMedId) return <MedicineCardScreen me={me} medicineId={cardMedId} onClose={() => { setCardMedId(null); load(); }} />;
  if (buying) return <PurchaseScreen me={me} onClose={() => { setBuying(false); load(); }} />;
  if (adding) return <MedicineCardScreen me={me} medicineId={null} onClose={() => { setAdding(false); load(); }} />;
  if (managing) return <CategoriesScreen me={me} onClose={() => { setManaging(false); load(); }} />;

  const selLabel = catSel.size === 0 ? 'Все' : catSel.size === 1 ? (categories.find((c) => catSel.has(c.id))?.name ?? '1') : `${catSel.size} выбрано`;

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 18, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primary} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
        <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, flex: 1 }}>Аптечка</Text>
        <Pressable style={[s.btnGhost, { paddingHorizontal: 12, paddingVertical: 9, marginRight: 8 }]} onPress={() => setBuying(true)}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>🛒 Покупка</Text>
        </Pressable>
        <Pressable style={[s.btn, { paddingHorizontal: 14, paddingVertical: 9 }]} onPress={() => setAdding(true)}>
          <Text style={s.btnText}>＋ Завести</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', backgroundColor: '#dcede3', borderRadius: 12, padding: 3, marginBottom: 12, gap: 3 }}>
        <Seg label="Запас" active={view === 'stock'} onPress={() => setView('stock')} />
        <Seg label="Весь справочник" active={view === 'catalog'} onPress={() => setView('catalog')} />
      </View>

      {/* Поиск */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 12, marginBottom: 10 }}>
        <Text style={{ color: colors.muted }}>🔍</Text>
        <TextInput
          style={{ flex: 1, paddingVertical: 10, fontSize: 15, color: colors.text }}
          value={query}
          onChangeText={setQuery}
          placeholder="Найти лекарство…"
          placeholderTextColor="#9fb1a8"
        />
        {query ? <Pressable onPress={() => setQuery('')}><Text style={{ color: colors.muted, fontSize: 16 }}>✕</Text></Pressable> : null}
      </View>

      {/* Надо докупить — сверху */}
      {view === 'stock' && audit.toBuy.length > 0 ? (
        <View style={[s.card, shadow, { borderColor: '#f0dcbc', backgroundColor: '#fbf5ec' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
            <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: colors.warn }}>Надо докупить</Text>
            <Pill kind="warn" text={String(audit.toBuy.length)} />
          </View>
          {audit.toBuy.map((b) => (
            <View key={b.medicineId} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
              <Text style={{ flex: 1, color: colors.text }}>
                {b.name}
                {b.dosage ? <Text style={s.muted}>  {b.dosage}</Text> : null}
              </Text>
              <Text style={{ color: colors.warn, fontSize: 12, fontWeight: '600' }}>
                {buyReasonLabel(b.reason)}{b.count > 1 ? ` · ${b.count}` : ''}
              </Text>
            </View>
          ))}
          <Pressable style={[s.btn, { marginTop: 10 }]} onPress={formPurchase}>
            <Text style={s.btnText}>Сформировать покупку</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Надо проверить — из фактов (срок / вскрытие / сверка остатка) */}
      {view === 'stock' && audit.toCheck.length > 0 ? (
        <View style={[s.card, shadow, { borderColor: '#cfe0d8', backgroundColor: '#eef5f1' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
            <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: colors.primaryDark }}>🔎 Надо проверить</Text>
            <Pill kind="ok" text={String(audit.toCheck.length)} />
          </View>
          {audit.toCheck.map((c) => (
            <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text }}>
                  {c.name}
                  {c.dosage ? <Text style={s.muted}>  {c.dosage}</Text> : null}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.muted }}>
                  {checkReasonLabel(c.reason)}{c.dueDate ? ` · ${fmtDate(c.dueDate)}` : ''}
                </Text>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: c.overdue ? colors.warn : colors.muted }}>
                {c.overdue ? 'пора' : 'скоро'}
              </Text>
            </View>
          ))}
          <Text style={{ fontSize: 11, color: colors.muted, marginTop: 8 }}>
            Прохождение проверки (докупить / всё ок / заменить) — следующим шагом.
          </Text>
        </View>
      ) : null}

      {/* Фильтр категорий (мультивыбор), свёрнут */}
      {categories.length > 0 ? (
        <View style={{ marginBottom: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Pressable onPress={() => setFilterOpen((v) => !v)} style={filterBar}>
              <Text style={{ color: colors.muted, fontSize: 13 }}>Категория: </Text>
              <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }} numberOfLines={1}>{selLabel}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{filterOpen ? '▲' : '▾'}</Text>
            </Pressable>
            <Pressable onPress={() => setManaging(true)} style={gearBtn}><Text style={{ color: colors.primary, fontSize: 16 }}>⚙</Text></Pressable>
          </View>
          {filterOpen ? (
            <View style={[s.row, { marginTop: 8 }]}>
              <Pressable onPress={() => setCatSel(new Set())} style={[s.chip, catSel.size === 0 && s.chipActive]}>
                <Text style={{ color: catSel.size === 0 ? '#fff' : colors.text }}>Все</Text>
              </Pressable>
              {categories.map((c) => {
                const on = catSel.has(c.id);
                return (
                  <Pressable key={c.id} onPress={() => toggleSel(c.id)} style={[s.chip, on && s.chipActive]}>
                    <Text style={{ color: on ? '#fff' : colors.text }}>{c.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : (
        <Pressable onPress={() => setManaging(true)} style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start', marginBottom: 8 }]}>
          <Text style={{ color: colors.primary }}>＋ Настроить категории</Text>
        </Pressable>
      )}

      {loading && packages.length === 0 ? <ActivityIndicator style={{ marginTop: 20 }} /> : null}

      {view === 'catalog' ? (
        <CatalogView medicines={catalogMeds} kindsByMedicine={kindsByMedicine} loading={loading} />
      ) : (
        <>
          {/* ПОСТОЯННЫЙ ЗАПАС */}
          <Pressable onPress={() => setStockOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, marginBottom: 10 }}>
            <Text style={[sh, { marginBottom: 0, flex: 1 }]}>Постоянный запас</Text>
            <Text style={{ color: colors.muted, fontSize: 15 }}>{stockOpen ? '▾' : '▸'}</Text>
          </Pressable>
          {stockOpen ? (
            !loading && stockGroups.length === 0 ? (
              <Text style={[s.muted, { marginBottom: 12 }]}>
                {q || catSel.size ? 'Ничего не найдено.' : 'Пока пусто. Заведи первое средство кнопкой «Завести».'}
              </Text>
            ) : (
              stockGroups.map((g) => (
                <CatSection key={g.id} group={g} categories={categories} open={open} setOpen={setOpen}
                  onTapState={tapDown} onSetState={changeState} onUse={useIt} onKind={reclassKind} onSection={reclassSection} onToggleCategory={toggleCategory} onOpenCard={setCardMedId} />
              ))
            )
          ) : null}

          {/* ОСТАТОК ОТ ЛЕЧЕНИЯ */}
          <Pressable onPress={() => setLeftoverOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 18, marginBottom: 10 }}>
            <Text style={[sh, { marginBottom: 0, flex: 1 }]}>Остаток от лечения</Text>
            <Text style={{ color: colors.muted, fontSize: 15 }}>{leftoverOpen ? '▾' : '▸'}</Text>
          </Pressable>
          {leftoverOpen ? (
            !loading && leftoverGroups.length === 0 ? (
              <View style={[s.card, shadow]}>
                <Text style={s.muted}>
                  {q || catSel.size ? 'В этом фильтре остатков нет.' : 'Пока нет остатков. Остаток появляется после лечения — отметь у средства тип «Остаток».'}
                </Text>
              </View>
            ) : (
              leftoverGroups.map((g) => (
                <CatSection key={g.id} group={g} categories={categories} open={open} setOpen={setOpen}
                  onTapState={tapDown} onSetState={changeState} onUse={useIt} onKind={reclassKind} onSection={reclassSection} onToggleCategory={toggleCategory} onOpenCard={setCardMedId} showOrigin />
              ))
            )
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

// ---------- Группа-категория ----------

function CatSection({ group, ...rest }: { group: CatGroup } & RowHandlers) {
  const [open2, setOpen2] = useState(true);
  return (
    <View style={{ marginBottom: 6 }}>
      <Pressable onPress={() => setOpen2((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6, marginTop: 2 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primaryDark, flex: 1 }}>
          {group.name} <Text style={{ color: colors.muted, fontWeight: '600' }}>· {group.items.length}</Text>
        </Text>
        <Text style={{ color: colors.muted, fontSize: 13 }}>{open2 ? '▾' : '▸'}</Text>
      </Pressable>
      {open2 ? group.items.map((a) => <MedRow key={a.medId} agg={a} {...rest} />) : null}
    </View>
  );
}

// ---------- Строка средства (свёрнутые упаковки) ----------

type RowHandlers = {
  categories: MedicineCategory[];
  open: Open;
  setOpen: (o: Open) => void;
  onTapState: (p: PackageRow) => void;
  onSetState: (p: PackageRow, st: StockState) => void;
  onUse: (p: PackageRow) => void;
  onKind: (p: PackageRow, k: PackageKind) => void;
  onSection: (p: PackageRow, sec: MedicineSection) => void;
  onToggleCategory: (p: PackageRow, id: string) => void;
  onOpenCard: (medId: string) => void;
  showOrigin?: boolean;
};

function MedRow({ agg, categories, open, setOpen, onTapState, onSetState, onUse, onKind, onSection, onToggleCategory, onOpenCard, showOrigin = false }: { agg: Agg } & RowHandlers) {
  const rep = agg.rep;
  const med = agg.med;
  const meta = stockMeta(rep.stock_state);
  const isEdit = open?.id === rep.id && open.mode === 'edit';
  const curCats = medCats(med).map((c) => c.id);
  const curSection: MedicineSection = (med?.section as MedicineSection) ?? 'medicine';
  const prim = primaryOf(med);
  const sub = [med?.form, rep.storage_place?.name].filter(Boolean).join(' · ');
  const extraCats = medCats(med).filter((c) => c.id !== prim.id);
  const spare = agg.pkgs.filter((p) => !p.opened_at && p.stock_state !== 'empty').length;

  return (
    <View style={[rowCard, shadow]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: meta.color }} />
        <Pressable onPress={() => onOpenCard(agg.medId)} hitSlop={6} style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>{med?.name ?? 'Без названия'}</Text>
        </Pressable>
        <Pressable onPress={() => onTapState(rep)} hitSlop={6} style={{ paddingVertical: 2, paddingHorizontal: 4 }}>
          <Text style={{ color: meta.color, fontWeight: '700', fontSize: 13 }}>{meta.label} <Text style={{ fontSize: 10 }}>▾</Text></Text>
        </Pressable>
        <Pressable onPress={() => onOpenCard(agg.medId)} hitSlop={6} style={editBtn}>
          <Text style={{ color: colors.primary, fontSize: 14 }}>✎</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 5, marginLeft: 18 }}>
        {sub ? <Text style={{ fontSize: 11.5, color: colors.muted }}>{sub}</Text> : null}
        {rep.kind === 'maintained' && spare > 0 ? <Tag text={`запас ${spare}`} tone="ok" /> : null}
        {extraCats.map((c) => <Tag key={c.id} text={c.name} />)}
        {curSection !== 'medicine' ? <Tag text={sectionLabel(curSection)} /> : null}
      </View>

      {showOrigin ? (
        <Text style={{ fontSize: 11, color: colors.muted, marginTop: 4, marginLeft: 18 }}>
          {rep.origin_prescription ? `назначение: ${rep.origin_prescription.diagnosis ?? 'без диагноза'}` : 'назначение не указано'}
          {rep.expiry_date ? `  ·  до ${fmtDate(rep.expiry_date)}` : ''}
        </Text>
      ) : null}

      {isEdit ? (
        <View style={{ marginTop: 10, marginLeft: 18 }}>
          <Text style={{ fontSize: 11, color: colors.muted, marginBottom: 8 }}>Быстрая правка. Полная карточка — следующим шагом.</Text>
          <Text style={editLabel}>Состояние</Text>
          <View style={s.row}>
            {STOCK_STATES.map((st) => (
              <Pressable key={st.key} onPress={() => { setOpen(null); onSetState(rep, st.key); }} style={[s.chip, rep.stock_state === st.key && s.chipActive]}>
                <Text style={{ color: rep.stock_state === st.key ? '#fff' : colors.text }}>{st.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={[s.btnGhost, { marginBottom: 8 }]} onPress={() => onUse(rep)}>
            <Text style={{ color: colors.text }}>Использовал</Text>
          </Pressable>

          <Text style={editLabel}>Раздел</Text>
          <View style={s.row}>
            {SECTION_OPTIONS.map((o) => (
              <Pressable key={o.key} onPress={() => onSection(rep, o.key)} style={[s.chip, curSection === o.key && s.chipActive]}>
                <Text style={{ color: curSection === o.key ? '#fff' : colors.text }}>{o.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={editLabel}>Тип запаса</Text>
          <View style={s.row}>
            {KIND_OPTIONS.map((o) => (
              <Pressable key={o.key} onPress={() => onKind(rep, o.key)} style={[s.chip, rep.kind === o.key && s.chipActive]}>
                <Text style={{ color: rep.kind === o.key ? '#fff' : colors.text }}>{o.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={editLabel}>Категории (можно несколько)</Text>
          {categories.length === 0 ? (
            <Text style={{ fontSize: 12, color: colors.muted }}>Категорий пока нет — добавь в справочнике («⚙» вверху).</Text>
          ) : (
            <View style={s.row}>
              {categories.map((c) => {
                const on = curCats.includes(c.id);
                return (
                  <Pressable key={c.id} onPress={() => onToggleCategory(rep, c.id)} style={[s.chip, on && s.chipActive]}>
                    <Text style={{ color: on ? '#fff' : colors.text }}>{c.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

// ---------- Весь справочник ----------

function CatalogView({ medicines, kindsByMedicine, loading }: { medicines: Medicine[]; kindsByMedicine: Map<string, Set<PackageKind>>; loading: boolean }) {
  if (!loading && medicines.length === 0) return <Text style={s.muted}>Ничего не найдено.</Text>;
  return (
    <>
      <Text style={[s.muted, { marginBottom: 10 }]}>Все средства семьи. Подпись — из какого запаса.</Text>
      {medicines.map((m) => {
        const kinds = kindsByMedicine.get(m.id);
        const parts: string[] = [];
        if (kinds?.has('maintained')) parts.push('постоянный запас');
        if (kinds?.has('leftover')) parts.push('остаток');
        const origin = parts.length ? parts.join(' · ') : 'нет в наличии';
        const aud = audienceLabel(m.audience);
        const subx = [m.dosage, m.form].filter(Boolean).join(' · ');
        return (
          <View key={m.id} style={[rowCard, shadow]}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>{m.name}</Text>
            {subx ? <Text style={[s.muted, { marginTop: 2 }]}>{subx}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, gap: 6 }}>
              <Tag text={origin} tone={parts.length ? 'ok' : 'muted'} />
              {medCats(m).map((c) => <Tag key={c.id} text={c.name} />)}
              {m.section && m.section !== 'medicine' ? <Tag text={sectionLabel(m.section)} /> : null}
              {aud ? <Tag text={aud} /> : null}
            </View>
          </View>
        );
      })}
    </>
  );
}

// ---------- Мелкие компоненты ----------

function Seg({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center', backgroundColor: active ? '#fff' : 'transparent', ...(active ? shadow : {}) }}>
      <Text style={{ color: active ? colors.primaryDark : colors.muted, fontWeight: active ? '700' : '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

function Pill({ kind, text }: { kind: 'ok' | 'warn'; text: string }) {
  const m = kind === 'ok' ? { color: '#2f7d61', bg: '#e6f4ee', bd: '#c5e6d8' } : { color: '#a15c1e', bg: '#fbf0e0', bd: '#f0dcbc' };
  return (
    <View style={{ backgroundColor: m.bg, borderColor: m.bd, borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 4 }}>
      <Text style={{ color: m.color, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

function Tag({ text, tone = 'plain' }: { text: string; tone?: 'plain' | 'ok' | 'muted' }) {
  const m = tone === 'ok' ? { color: '#2f7d61', bg: '#e6f4ee' } : tone === 'muted' ? { color: colors.muted, bg: '#eef2f0' } : { color: '#46564f', bg: '#eef2f0' };
  return (
    <View style={{ backgroundColor: m.bg, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={{ color: m.color, fontSize: 11 }}>{text}</Text>
    </View>
  );
}

const sh = { fontSize: 18, fontWeight: '600' as const, color: colors.text, marginBottom: 10 };
const editLabel = { fontSize: 12, color: colors.muted, marginTop: 8, marginBottom: 4 };
const rowCard = { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingVertical: 11, paddingHorizontal: 13, marginBottom: 8 };
const filterBar = { flex: 1, flexDirection: 'row' as const, alignItems: 'center' as const, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 13 };
const gearBtn = { borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' as const, justifyContent: 'center' as const };
const editBtn = { borderWidth: 1, borderColor: colors.border, borderRadius: 9, width: 30, height: 30, alignItems: 'center' as const, justifyContent: 'center' as const };
