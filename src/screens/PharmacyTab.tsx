import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator, Alert, RefreshControl } from 'react-native';
import type { Person, PackageRow, StockState, Medicine, MedicineCategory, PackageKind, MedicineSection } from '../types';
import { STOCK_STATES, stockMeta, audienceLabel, sectionLabel, SECTION_OPTIONS, KIND_OPTIONS } from '../types';
import {
  listPackages, listMedicines, listCategories,
  setPackageState, setPackageKind, setMedicineSection, setMedicineCategories, recordUsage,
} from '../lib/db';
import { s, colors } from '../theme';
import AddMedicineScreen from './AddMedicineScreen';
import CategoriesScreen from './CategoriesScreen';

type View2 = 'stock' | 'catalog';
type Open = { id: string; mode: 'state' | 'edit' } | null;

const shadow = {
  shadowColor: '#1f3c30',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
};

function fmtDate(d: string | null | undefined): string {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return d;
  return `${day}.${m}.${y.slice(2)}`;
}

function medCats(p: PackageRow): { id: string; name: string }[] {
  return p.medicine?.categories ?? [];
}

export default function PharmacyTab({
  me,
  autoAdd = false,
  onAutoAddHandled,
}: {
  me: Person;
  autoAdd?: boolean;
  onAutoAddHandled?: () => void;
}) {
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [categories, setCategories] = useState<MedicineCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [view, setView] = useState<View2>('stock');
  const [catFilter, setCatFilter] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);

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

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (autoAdd) {
      setAdding(true);
      onAutoAddHandled?.();
    }
  }, [autoAdd, onAutoAddHandled]);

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
  const toBuy = useMemo(
    () => maintained.filter((p) => p.stock_state === 'low' || p.stock_state === 'empty'),
    [maintained],
  );

  function applyCat(list: PackageRow[]): PackageRow[] {
    if (!catFilter) return list;
    return list.filter((p) => medCats(p).some((c) => c.id === catFilter));
  }

  async function changeState(pkg: PackageRow, st: StockState) {
    try {
      await setPackageState(me.family_id, pkg.id, st);
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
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
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
  }

  async function reclassKind(pkg: PackageRow, kind: PackageKind) {
    try {
      await setPackageKind(pkg.id, kind);
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
  }

  async function reclassSection(pkg: PackageRow, section: MedicineSection) {
    if (!pkg.medicine_id) return;
    try {
      await setMedicineSection(pkg.medicine_id, section);
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
  }

  async function toggleCategory(pkg: PackageRow, catId: string) {
    if (!pkg.medicine_id) return;
    const cur = medCats(pkg).map((c) => c.id);
    const next = cur.includes(catId) ? cur.filter((x) => x !== catId) : [...cur, catId];
    try {
      await setMedicineCategories(me.family_id, pkg.medicine_id, next);
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
  }

  function formPurchase() {
    if (toBuy.length === 0) {
      Alert.alert('Всё есть', 'Ничего не заканчивается — покупать нечего.');
      return;
    }
    const lines = toBuy
      .map((p) => {
        const n = p.medicine?.name ?? 'Без названия';
        const d = p.medicine?.dosage ? ` ${p.medicine.dosage}` : '';
        return `• ${n}${d}`;
      })
      .join('\n');
    Alert.alert(`Список покупки · ${toBuy.length}`, `${lines}\n\n(предпросмотр — экран покупки добавим позже)`);
  }

  if (adding) {
    return (
      <AddMedicineScreen
        me={me}
        onClose={() => {
          setAdding(false);
          load();
        }}
      />
    );
  }

  if (managing) {
    return (
      <CategoriesScreen
        me={me}
        onClose={() => {
          setManaging(false);
          load();
        }}
      />
    );
  }

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 18, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primary} />}
    >
      {/* Шапка */}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
        <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, flex: 1 }}>Аптечка</Text>
        <Pressable style={[s.btn, { paddingHorizontal: 14, paddingVertical: 9 }]} onPress={() => setAdding(true)}>
          <Text style={s.btnText}>＋ Завести</Text>
        </Pressable>
      </View>

      {/* Переключатель Запас / Весь справочник */}
      <View style={{ flexDirection: 'row', backgroundColor: '#dcede3', borderRadius: 12, padding: 3, marginBottom: 14, gap: 3 }}>
        <Seg label="Запас" active={view === 'stock'} onPress={() => setView('stock')} />
        <Seg label="Весь справочник" active={view === 'catalog'} onPress={() => setView('catalog')} />
      </View>

      {/* Фильтр по категориям + справочник */}
      <View style={{ marginBottom: 6 }}>
        <View style={s.row}>
          {categories.length > 0 ? (
            <Pressable onPress={() => setCatFilter(null)} style={[s.chip, catFilter === null && s.chipActive]}>
              <Text style={{ color: catFilter === null ? '#fff' : colors.text }}>Все</Text>
            </Pressable>
          ) : null}
          {categories.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => setCatFilter(catFilter === c.id ? null : c.id)}
              style={[s.chip, catFilter === c.id && s.chipActive]}
            >
              <Text style={{ color: catFilter === c.id ? '#fff' : colors.text }}>{c.name}</Text>
            </Pressable>
          ))}
          <Pressable onPress={() => setManaging(true)} style={[s.chip, { borderStyle: 'dashed' }]}>
            <Text style={{ color: colors.primary }}>{categories.length ? 'Категории ⚙' : '＋ Настроить категории'}</Text>
          </Pressable>
        </View>
      </View>

      {loading && packages.length === 0 ? <ActivityIndicator style={{ marginTop: 20 }} /> : null}

      {view === 'catalog' ? (
        <CatalogView
          medicines={
            catFilter ? medicines.filter((m) => (m.categories ?? []).some((c) => c.id === catFilter)) : medicines
          }
          kindsByMedicine={kindsByMedicine}
          loading={loading}
        />
      ) : (
        <>
          {/* ПОСТОЯННЫЙ ЗАПАС */}
          <Text style={[sh, { marginTop: 6 }]}>Постоянный запас</Text>

          {toBuy.length > 0 && (
            <View style={[s.card, shadow, { borderColor: '#f0dcbc', backgroundColor: '#fbf5ec' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: colors.warn }}>Надо докупить</Text>
                <Pill kind="warn" text={String(toBuy.length)} />
              </View>
              {toBuy.map((p) => (
                <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
                  <Text style={{ flex: 1, color: colors.text }}>
                    {p.medicine?.name ?? 'Без названия'}
                    {p.medicine?.dosage ? <Text style={s.muted}>  {p.medicine.dosage}</Text> : null}
                  </Text>
                  <Text style={{ color: stockMeta(p.stock_state).color, fontSize: 12, fontWeight: '600' }}>
                    {stockMeta(p.stock_state).label}
                  </Text>
                </View>
              ))}
              <Pressable style={[s.btn, { marginTop: 10 }]} onPress={formPurchase}>
                <Text style={s.btnText}>Сформировать покупку</Text>
              </Pressable>
            </View>
          )}

          {(() => {
            const list = applyCat(maintained);
            if (!loading && list.length === 0) {
              return (
                <Text style={[s.muted, { marginBottom: 12 }]}>
                  {catFilter ? 'В этой категории пусто.' : 'Пока пусто. Заведи первое средство кнопкой «Завести».'}
                </Text>
              );
            }
            return SECTION_OPTIONS.map((sec) => {
              const inSec = list.filter((p) => (p.medicine?.section ?? 'medicine') === sec.key);
              if (inSec.length === 0) return null;
              return (
                <View key={sec.key} style={{ marginBottom: 4 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primaryDark, marginBottom: 8, marginTop: 4 }}>
                    {sec.label}
                  </Text>
                  {inSec.map((pkg) => (
                    <MedItem
                      key={pkg.id}
                      pkg={pkg}
                      categories={categories}
                      open={open}
                      setOpen={setOpen}
                      onState={changeState}
                      onUse={useIt}
                      onKind={reclassKind}
                      onSection={reclassSection}
                      onToggleCategory={toggleCategory}
                    />
                  ))}
                </View>
              );
            });
          })()}

          {/* ОСТАТОК ОТ ЛЕЧЕНИЯ */}
          <Text style={[sh, { marginTop: 18 }]}>Остаток от лечения</Text>
          {(() => {
            const list = applyCat(leftover);
            if (!loading && list.length === 0) {
              return (
                <View style={[s.card, shadow]}>
                  <Text style={s.muted}>
                    {catFilter
                      ? 'В этой категории остатков нет.'
                      : 'Пока нет остатков. Остаток появляется после лечения по назначению — отметь у средства тип «Остаток».'}
                  </Text>
                </View>
              );
            }
            return list.map((pkg) => (
              <MedItem
                key={pkg.id}
                pkg={pkg}
                categories={categories}
                open={open}
                setOpen={setOpen}
                onState={changeState}
                onUse={useIt}
                onKind={reclassKind}
                onSection={reclassSection}
                onToggleCategory={toggleCategory}
                showOrigin
              />
            ));
          })()}
        </>
      )}
    </ScrollView>
  );
}

// ---------- Весь справочник ----------

function CatalogView({
  medicines,
  kindsByMedicine,
  loading,
}: {
  medicines: Medicine[];
  kindsByMedicine: Map<string, Set<PackageKind>>;
  loading: boolean;
}) {
  if (!loading && medicines.length === 0) {
    return <Text style={s.muted}>Справочник пуст.</Text>;
  }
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
        const sub = [m.dosage, m.form].filter(Boolean).join(' · ');
        return (
          <View key={m.id} style={[s.card, shadow, { paddingVertical: 13 }]}>
            <Text style={s.h2}>{m.name}</Text>
            {sub ? <Text style={[s.muted, { marginTop: 2 }]}>{sub}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, gap: 6 }}>
              <Tag text={origin} tone={parts.length ? 'ok' : 'muted'} />
              {(m.categories ?? []).map((c) => (
                <Tag key={c.id} text={c.name} />
              ))}
              {m.section && m.section !== 'medicine' ? <Tag text={sectionLabel(m.section)} /> : null}
              {aud ? <Tag text={aud} /> : null}
            </View>
          </View>
        );
      })}
    </>
  );
}

// ---------- Карточка средства (в блоках запаса) ----------

function MedItem({
  pkg,
  categories,
  open,
  setOpen,
  onState,
  onUse,
  onKind,
  onSection,
  onToggleCategory,
  showOrigin = false,
}: {
  pkg: PackageRow;
  categories: MedicineCategory[];
  open: Open;
  setOpen: (o: Open) => void;
  onState: (p: PackageRow, st: StockState) => void;
  onUse: (p: PackageRow) => void;
  onKind: (p: PackageRow, k: PackageKind) => void;
  onSection: (p: PackageRow, sec: MedicineSection) => void;
  onToggleCategory: (p: PackageRow, id: string) => void;
  showOrigin?: boolean;
}) {
  const meta = stockMeta(pkg.stock_state);
  const sub = [pkg.medicine?.dosage, pkg.medicine?.form].filter(Boolean).join(' · ');
  const aud = audienceLabel(pkg.medicine?.audience);
  const isState = open?.id === pkg.id && open.mode === 'state';
  const isEdit = open?.id === pkg.id && open.mode === 'edit';
  const curCats = medCats(pkg).map((c) => c.id);
  const curSection: MedicineSection = (pkg.medicine?.section as MedicineSection) ?? 'medicine';

  function toggle(mode: 'state' | 'edit') {
    if (open?.id === pkg.id && open.mode === mode) setOpen(null);
    else setOpen({ id: pkg.id, mode });
  }

  return (
    <View style={[s.card, shadow]}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={s.h2}>{pkg.medicine?.name ?? 'Без названия'}</Text>
          {sub || pkg.storage_place ? (
            <Text style={[s.muted, { marginTop: 2 }]}>
              {sub}
              {pkg.storage_place ? `${sub ? '  ·  ' : ''}${pkg.storage_place.name}` : ''}
            </Text>
          ) : null}

          {showOrigin ? (
            <Text style={{ fontSize: 12, color: colors.muted, marginTop: 4 }}>
              {pkg.origin_prescription
                ? `назначение: ${pkg.origin_prescription.diagnosis ?? 'без диагноза'}${
                    pkg.origin_prescription.date ? ` · ${fmtDate(pkg.origin_prescription.date)}` : ''
                  }`
                : 'назначение не указано'}
              {pkg.expiry_date ? `  ·  до ${fmtDate(pkg.expiry_date)}` : ''}
            </Text>
          ) : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, gap: 6 }}>
            {medCats(pkg).map((c) => (
              <Tag key={c.id} text={c.name} />
            ))}
            {curSection !== 'medicine' ? <Tag text={sectionLabel(curSection)} /> : null}
            {aud ? <Tag text={aud} /> : null}
          </View>
        </View>
        <Text style={{ color: meta.color, fontWeight: '700' }}>{meta.label}</Text>
      </View>

      <View style={{ flexDirection: 'row', marginTop: 10, gap: 8 }}>
        <Pressable style={[s.btnGhost, { flex: 1 }]} onPress={() => toggle('state')}>
          <Text style={{ color: colors.text }}>Состояние</Text>
        </Pressable>
        <Pressable style={[s.btnGhost, { flex: 1 }]} onPress={() => onUse(pkg)}>
          <Text style={{ color: colors.text }}>Использовал</Text>
        </Pressable>
        <Pressable style={[s.btnGhost, { flex: 1 }]} onPress={() => toggle('edit')}>
          <Text style={{ color: colors.primary }}>Изменить</Text>
        </Pressable>
      </View>

      {isState ? (
        <View style={[s.row, { marginTop: 10 }]}>
          {STOCK_STATES.map((st) => (
            <Pressable
              key={st.key}
              onPress={() => {
                setOpen(null);
                onState(pkg, st.key);
              }}
              style={[s.chip, pkg.stock_state === st.key && s.chipActive]}
            >
              <Text style={{ color: pkg.stock_state === st.key ? '#fff' : colors.text }}>{st.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {isEdit ? (
        <View style={{ marginTop: 10 }}>
          <Text style={editLabel}>Раздел</Text>
          <View style={s.row}>
            {SECTION_OPTIONS.map((o) => (
              <Pressable
                key={o.key}
                onPress={() => onSection(pkg, o.key)}
                style={[s.chip, curSection === o.key && s.chipActive]}
              >
                <Text style={{ color: curSection === o.key ? '#fff' : colors.text }}>{o.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={editLabel}>Тип запаса</Text>
          <View style={s.row}>
            {KIND_OPTIONS.map((o) => (
              <Pressable key={o.key} onPress={() => onKind(pkg, o.key)} style={[s.chip, pkg.kind === o.key && s.chipActive]}>
                <Text style={{ color: pkg.kind === o.key ? '#fff' : colors.text }}>{o.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={editLabel}>Категории (можно несколько)</Text>
          {categories.length === 0 ? (
            <Text style={{ fontSize: 12, color: colors.muted, marginBottom: 4 }}>
              Категорий пока нет — добавь их в справочнике («Категории ⚙» вверху).
            </Text>
          ) : (
            <View style={s.row}>
              {categories.map((c) => {
                const on = curCats.includes(c.id);
                return (
                  <Pressable key={c.id} onPress={() => onToggleCategory(pkg, c.id)} style={[s.chip, on && s.chipActive]}>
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

// ---------- Мелкие компоненты ----------

function Seg({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flex: 1,
        paddingVertical: 9,
        borderRadius: 10,
        alignItems: 'center',
        backgroundColor: active ? '#fff' : 'transparent',
        ...(active ? shadow : {}),
      }}
    >
      <Text style={{ color: active ? colors.primaryDark : colors.muted, fontWeight: active ? '700' : '600', fontSize: 13 }}>
        {label}
      </Text>
    </Pressable>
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

function Tag({ text, tone = 'plain' }: { text: string; tone?: 'plain' | 'ok' | 'muted' }) {
  const m =
    tone === 'ok'
      ? { color: '#2f7d61', bg: '#e6f4ee' }
      : tone === 'muted'
      ? { color: colors.muted, bg: '#eef2f0' }
      : { color: '#46564f', bg: '#eef2f0' };
  return (
    <View style={{ backgroundColor: m.bg, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={{ color: m.color, fontSize: 11 }}>{text}</Text>
    </View>
  );
}

const sh = { fontSize: 18, fontWeight: '600' as const, color: colors.text, marginBottom: 10 };
const editLabel = { fontSize: 12, color: colors.muted, marginTop: 8, marginBottom: 4 };
