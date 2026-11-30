import { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Alert, ActivityIndicator, Switch } from 'react-native';
import type {
  Person, Medicine, PackageRow, MedicineCategory, StoragePlace,
  MedicineSection, StockState, PackageKind, ReplacementKind, AudienceScope,
} from '../types';
import {
  SECTION_OPTIONS, STOCK_STATES, stockMeta, AUDIENCE_SCOPE_OPTIONS, FORM_OPTIONS, KIND_OPTIONS,
  REPLACEMENT_OPTIONS, unitForForm,
} from '../types';
import {
  listMedicines, listPackages, listCategories, listFamilyMembers, listStoragePlaces,
  addStoragePlace, addCategory, updateMedicine, createMedicineRow, setMedicineKind, setMedicineCategories,
  setMedicinePersons, updatePackage, addPackage, deletePackage, linkReplacement,
  listMedicineUsage, type MedicineUsage,
} from '../lib/db';
import { s, colors } from '../theme';

function parseDateLoose(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  let m;
  if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return t;
  if ((m = t.match(/^(\d{4})-(\d{1,2})$/))) return `${m[1]}-${m[2].padStart(2, '0')}-01`;
  if ((m = t.match(/^(\d{1,2})[.\/](\d{4})$/))) return `${m[2]}-${m[1].padStart(2, '0')}-01`;
  if ((m = t.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})$/)))
    return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
function numOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isNaN(n) ? null : n;
}
function intOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = parseInt(t, 10);
  return Number.isNaN(n) ? null : n;
}

type PkgEdit = {
  id?: string;
  stock_state: StockState;
  storage_place_id: string | null;
  expiryStr: string;
  openedStr: string;
  dosage: string;
  _new?: boolean;
  _del?: boolean;
};

export default function MedicineCardScreen({
  me, medicineId, onClose,
}: { me: Person; medicineId: string | null; onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Средство
  const [name, setName] = useState('');
  const [section, setSection] = useState<MedicineSection>('medicine');
  const [kind, setKind] = useState<PackageKind>('maintained');
  const [scope, setScope] = useState<AudienceScope>('all');
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [newCat, setNewCat] = useState('');
  const [form, setForm] = useState('');
  const [packQty, setPackQty] = useState('');
  const [packUnit, setPackUnit] = useState('');
  const [ingredient, setIngredient] = useState('');
  const [dosage, setDosage] = useState('');
  const [purpose, setPurpose] = useState('');
  const [rules, setRules] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  // Правила
  const [keepStock, setKeepStock] = useState(false);
  const [stockTarget, setStockTarget] = useState('2');
  const [checkExpiry, setCheckExpiry] = useState(true);
  const [expiryWarn, setExpiryWarn] = useState('6');
  const [checkAfterOpen, setCheckAfterOpen] = useState(false);
  const [openLifeDays, setOpenLifeDays] = useState('');
  const [checkUsage, setCheckUsage] = useState(false);
  const [usageDays, setUsageDays] = useState('60');
  const [schemeLinked, setSchemeLinked] = useState(false);
  const [illnessDays, setIllnessDays] = useState('7');
  // Упаковки
  const [pkgs, setPkgs] = useState<PkgEdit[]>([]);
  // Справочники
  const [categories, setCategories] = useState<MedicineCategory[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [places, setPlaces] = useState<StoragePlace[]>([]);
  const [allMeds, setAllMeds] = useState<Medicine[]>([]);
  const [usage, setUsage] = useState<MedicineUsage | null>(null);
  const [mode, setMode] = useState<'view' | 'edit'>(medicineId ? 'view' : 'edit');
  // Замена
  const [replPicker, setReplPicker] = useState(false);
  const [replFilter, setReplFilter] = useState('');
  const [replMed, setReplMed] = useState<{ id: string; name: string } | null>(null);
  const [replKind, setReplKind] = useState<ReplacementKind>('full');

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [meds, packages, cats, ppl, plc] = await Promise.all([
          listMedicines(me.family_id),
          listPackages(me.family_id),
          listCategories(me.family_id).catch(() => [] as MedicineCategory[]),
          listFamilyMembers(me.family_id).catch(() => [] as Person[]),
          listStoragePlaces(me.family_id).catch(() => [] as StoragePlace[]),
        ]);
        setAllMeds(meds);
        setCategories(cats);
        setPersons(ppl);
        setPlaces(plc);
        const med = medicineId ? (meds.find((m) => m.id === medicineId) ?? null) : null;
        if (med) {
          setName(med.name ?? '');
          setSection((med.section as MedicineSection) ?? 'medicine');
          setKind((med.kind as PackageKind) ?? 'maintained');
          setScope((med.audience_scope as AudienceScope) ?? 'all');
          setPersonIds((med.persons ?? []).map((p) => p.id));
          setCategoryIds((med.categories ?? []).map((c) => c.id));
          setPrimaryId(med.primary_category_id ?? (med.categories?.[0]?.id ?? null));
          setForm(med.form ?? '');
          setPackQty(med.pack_qty != null ? String(med.pack_qty) : '');
          setPackUnit(med.pack_unit ?? '');
          setIngredient(med.active_ingredient ?? '');
          setDosage(med.dosage ?? '');
          setPurpose(med.purpose ?? '');
          setRules(med.usage_rules ?? '');
          setDescription(med.description ?? '');
          setNotes(med.notes ?? '');
          setKeepStock(!!med.keep_stock);
          setStockTarget(med.stock_target != null ? String(med.stock_target) : '2');
          setCheckExpiry(med.check_expiry !== false);
          setExpiryWarn(med.expiry_warn_months != null ? String(med.expiry_warn_months) : '6');
          setCheckAfterOpen(!!med.check_after_open);
          setOpenLifeDays(med.open_life_days != null ? String(med.open_life_days) : '');
          setCheckUsage(!!med.check_usage);
          setUsageDays(med.usage_check_days != null ? String(med.usage_check_days) : '60');
          setSchemeLinked(!!med.scheme_linked);
          setIllnessDays(med.illness_check_days != null ? String(med.illness_check_days) : '7');
        }
        if (medicineId) {
          const mine = packages.filter((p) => p.medicine_id === medicineId);
          setPkgs(mine.map((p) => ({
            id: p.id,
            stock_state: p.stock_state,
            storage_place_id: p.storage_place_id ?? null,
            expiryStr: p.expiry_date ?? '',
            openedStr: p.opened_at ?? '',
            dosage: p.dosage ?? '',
          })));
        } else {
          setPkgs([{ stock_state: 'new', storage_place_id: null, expiryStr: '', openedStr: '', dosage: '', _new: true }]);
        }
        if (medicineId) {
          try { setUsage(await listMedicineUsage(me.family_id, medicineId)); } catch { /* мягко */ }
        }
      } catch (e: any) {
        Alert.alert('Ошибка', e?.message ?? String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [me.family_id, medicineId]);

  function pickForm(f: string) {
    const next = form === f ? '' : f;
    setForm(next);
    const u = unitForForm(next);
    if (u && !packUnit) setPackUnit(u);
  }
  function toggleCat(id: string) {
    setCategoryIds((prev) => {
      const on = prev.includes(id);
      const next = on ? prev.filter((x) => x !== id) : [...prev, id];
      if (on && primaryId === id) setPrimaryId(next[0] ?? null);
      if (!on && !primaryId) setPrimaryId(id);
      return next;
    });
  }
  async function addCatInline() {
    const n = newCat.trim();
    if (!n) return;
    try {
      const c = await addCategory(me.family_id, n);
      setCategories((prev) => [...prev, c]);
      setCategoryIds((prev) => [...prev, c.id]);
      if (!primaryId) setPrimaryId(c.id);
      setNewCat('');
    } catch (e: any) { Alert.alert('Ошибка', e?.message ?? String(e)); }
  }
  function togglePerson(id: string) {
    setScope('personal');
    setPersonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function pickScope(sc: AudienceScope) {
    setScope(sc);
    if (sc !== 'personal') setPersonIds([]);
  }
  function setPkg(i: number, patch: Partial<PkgEdit>) {
    setPkgs((prev) => prev.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  }
  function addPkgRow() {
    setPkgs((prev) => [...prev, { stock_state: 'new', storage_place_id: null, expiryStr: '', openedStr: '', dosage, _new: true }]);
  }

  const spare = useMemo(
    () => pkgs.filter((p) => !p._del && !p.openedStr.trim() && p.stock_state !== 'empty').length,
    [pkgs],
  );

  async function save() {
    if (!name.trim()) { Alert.alert('Укажи название'); return; }
    setBusy(true);
    try {
      const fields = {
        name: name.trim(),
        section,
        audience_scope: scope,
        form: form || null,
        active_ingredient: ingredient.trim() || null,
        dosage: dosage.trim() || null,
        pack_qty: numOrNull(packQty),
        pack_unit: packUnit.trim() || null,
        purpose: purpose.trim() || null,
        usage_rules: rules.trim() || null,
        description: description.trim() || null,
        notes: notes.trim() || null,
        primary_category_id: primaryId,
        keep_stock: keepStock,
        stock_target: intOrNull(stockTarget) ?? 2,
        check_expiry: checkExpiry,
        expiry_warn_months: intOrNull(expiryWarn) ?? 6,
        check_after_open: checkAfterOpen,
        open_life_days: intOrNull(openLifeDays),
        check_usage: checkUsage,
        usage_check_days: intOrNull(usageDays) ?? 60,
        scheme_linked: schemeLinked,
        illness_check_days: intOrNull(illnessDays) ?? 7,
      };
      let medId = medicineId;
      if (medId) {
        await updateMedicine(medId, fields);
        await setMedicineKind(medId, kind);
      } else {
        medId = await createMedicineRow(me.family_id, { ...fields, kind });
      }
      await setMedicineCategories(me.family_id, medId, categoryIds);
      await setMedicinePersons(me.family_id, medId, scope === 'personal' ? personIds : []);

      for (const p of pkgs) {
        const facts = {
          stock_state: p.stock_state,
          storage_place_id: p.storage_place_id,
          expiry_date: parseDateLoose(p.expiryStr),
          opened_at: parseDateLoose(p.openedStr),
          dosage: p.dosage.trim() || null,
        };
        if (p._del && p.id) await deletePackage(p.id);
        else if (p.id) await updatePackage(p.id, facts);
        else await addPackage(me.family_id, medId, kind, facts);
      }
      if (replMed) {
        try { await linkReplacement(me.family_id, medId, replMed.id, replKind); } catch { /* мягко */ }
      }
      onClose();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <View style={[s.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={colors.primary} /></View>;
  }

  // ----- Просмотр заведённого средства (только чтение) -----
  if (medicineId && mode === 'view') {
    const sectionLabel = SECTION_OPTIONS.find((o) => o.key === section)?.label ?? '';
    const kindLabel = KIND_OPTIONS.find((o) => o.key === kind)?.label ?? '';
    const audienceText = scope === 'personal'
      ? personIds.map((id) => persons.find((p) => p.id === id)?.name).filter(Boolean).join(', ')
      : (AUDIENCE_SCOPE_OPTIONS.find((o) => o.key === scope)?.label ?? '');
    const catNames = categoryIds.map((id) => categories.find((c) => c.id === id)?.name).filter(Boolean) as string[];
    const livePkgs = pkgs.filter((p) => !p._del);
    return (
      <ScrollView style={s.screen} contentContainerStyle={{ padding: 16, paddingBottom: 28 }}>
        <Pressable onPress={onClose} style={{ marginBottom: 8 }}><Text style={{ color: colors.muted }}>‹ Аптечка</Text></Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12, gap: 10 }}>
          <Text style={{ flex: 1, fontSize: 23, fontWeight: '700', color: colors.text }}>{name}</Text>
          <Pressable onPress={() => setMode('edit')} style={[s.chip, s.chipActive]}>
            <Text style={{ color: '#fff', fontWeight: '600' }}>✎ Изменить</Text>
          </Pressable>
        </View>

        <View style={card}>
          <Text style={{ fontSize: 13.5, color: colors.text }}>{[sectionLabel, kindLabel, audienceText].filter(Boolean).join('  ·  ')}</Text>
          {kind === 'maintained' ? (
            <Text style={{ fontSize: 12, fontWeight: '700', color: spare > 0 ? colors.primaryDark : colors.warn, marginTop: 4 }}>
              📦 {spare > 0 ? `Запас: есть · ${spare} закр.` : 'Запас: нет'}
            </Text>
          ) : null}
          {catNames.length ? (
            <View style={[s.row, { marginTop: 8 }]}>
              {catNames.map((n) => (
                <View key={n} style={[s.chip, { backgroundColor: colors.tint }]}><Text style={{ color: colors.primaryDark }}>{n}</Text></View>
              ))}
            </View>
          ) : null}
          {(form || ingredient || dosage) ? (
            <Text style={{ fontSize: 12.5, color: colors.muted, marginTop: 8 }}>{[form, ingredient, dosage].filter(Boolean).join('  ·  ')}</Text>
          ) : null}
        </View>

        {(description || purpose || rules) ? (
          <View style={card}>
            <STitle text="Для чего и как" />
            {description ? (<><Label text="Что это" /><Text style={viewText}>{description}</Text></>) : null}
            {purpose ? (<><Label text="Для чего" /><Text style={viewText}>{purpose}</Text></>) : null}
            {rules ? (<><Label text="Схема применения" /><Text style={viewText}>{rules}</Text></>) : null}
          </View>
        ) : null}

        {usage && (usage.symptoms.length > 0 || usage.prescriptions.length > 0) ? (
          <View style={card}>
            <STitle text="Где используется" />
            {usage.symptoms.length > 0 ? (
              <>
                <Label text="В лечении симптомов" />
                <View style={s.row}>
                  {usage.symptoms.map((sx) => (
                    <View key={sx.id} style={[s.chip, { backgroundColor: colors.tint }]}><Text style={{ color: colors.primaryDark }}>{sx.name}</Text></View>
                  ))}
                </View>
              </>
            ) : null}
            {usage.prescriptions.length > 0 ? (
              <>
                <Label text="Назначали врачи" />
                {usage.prescriptions.map((p) => (
                  <Text key={p.id} style={{ fontSize: 13, color: colors.text, marginTop: 3 }}>
                    {[p.date ? p.date.slice(0, 10) : null, p.diagnosis, p.doctor].filter(Boolean).join(' · ') || 'назначение'}
                  </Text>
                ))}
              </>
            ) : null}
          </View>
        ) : null}

        {notes ? (
          <View style={card}>
            <STitle text="Мои заметки" />
            <Text style={viewText}>{notes}</Text>
          </View>
        ) : null}

        {livePkgs.length ? (
          <View style={card}>
            <STitle text={`Упаковки · ${livePkgs.length}`} />
            {livePkgs.map((p, i) => {
              const m = stockMeta(p.stock_state);
              const place = places.find((pl) => pl.id === p.storage_place_id)?.name;
              const extra = [place, p.expiryStr ? `до ${p.expiryStr}` : null, p.openedStr ? `вскрыт ${p.openedStr}` : 'закрыт', p.dosage || null].filter(Boolean).join(' · ');
              return (
                <View key={p.id ?? `v${i}`} style={{ paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderTopColor: '#f0f4f2' }}>
                  <Text style={{ fontSize: 13.5, color: colors.text }}>Упаковка {i + 1} <Text style={{ color: m.color, fontWeight: '700' }}>· {m.label}</Text></Text>
                  {extra ? <Text style={{ fontSize: 12, color: colors.muted, marginTop: 2 }}>{extra}</Text> : null}
                </View>
              );
            })}
          </View>
        ) : null}

        <Pressable style={[s.btn, { marginTop: 6 }]} onPress={() => setMode('edit')}><Text style={s.btnText}>✎ Изменить</Text></Pressable>
        <Pressable style={[s.btnGhost, { marginTop: 10 }]} onPress={onClose}><Text style={{ color: colors.text }}>Закрыть</Text></Pressable>
      </ScrollView>
    );
  }

  const replList = allMeds
    .filter((m) => m.id !== medicineId)
    .filter((m) => (replFilter.trim() ? m.name.toLowerCase().includes(replFilter.trim().toLowerCase()) : true))
    .slice(0, 25);

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ padding: 16, paddingBottom: 28 }}>
      <Pressable onPress={onClose} style={{ marginBottom: 8 }}><Text style={{ color: colors.muted }}>‹ Аптечка</Text></Pressable>
      <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, marginBottom: 12 }}>{medicineId ? 'Карточка средства' : 'Завести средство'}</Text>

      {/* Средство */}
      <View style={card}>
        <STitle text="Средство" />
        <Label text="Название" req />
        <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Название" />

        <Label text="Тип запаса" />
        <View style={s.row}>
          {KIND_OPTIONS.map((o) => (
            <Chip key={o.key} on={kind === o.key} label={o.label} onPress={() => setKind(o.key)} />
          ))}
        </View>
        {kind === 'maintained' ? (
          <Text style={{ fontSize: 12, fontWeight: '700', color: spare > 0 ? colors.primaryDark : colors.warn, marginTop: 2 }}>
            📦 {spare > 0 ? `Запас: есть · ${spare} закр.` : 'Запас: нет'}
          </Text>
        ) : (
          <Text style={hint}>Остаток — храним и знаем, не проверяем и не докупаем.</Text>
        )}

        <Label text="Раздел" />
        <View style={s.row}>
          {SECTION_OPTIONS.map((o) => (
            <Chip key={o.key} on={section === o.key} label={o.label} onPress={() => setSection(o.key)} />
          ))}
        </View>

        <Label text="Категории (можно несколько)" />
        <View style={s.row}>
          {categories.map((c) => (
            <Chip key={c.id} on={categoryIds.includes(c.id)} label={c.name} onPress={() => toggleCat(c.id)} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput style={[s.input, { flex: 1 }]} value={newCat} onChangeText={setNewCat} placeholder="…новая категория" onSubmitEditing={addCatInline} />
          <Pressable style={[s.btnGhost, { justifyContent: 'center', paddingHorizontal: 16 }]} onPress={addCatInline}><Text style={{ color: colors.primary }}>＋</Text></Pressable>
        </View>
        {categoryIds.length > 1 ? (
          <>
            <Label text="Главная категория (группа в списке)" />
            <View style={s.row}>
              {categoryIds.map((cid) => {
                const c = categories.find((x) => x.id === cid);
                if (!c) return null;
                return <Chip key={cid} on={primaryId === cid} label={c.name} onPress={() => setPrimaryId(cid)} />;
              })}
            </View>
          </>
        ) : null}

        <Label text="Для кого" />
        <View style={s.row}>
          {AUDIENCE_SCOPE_OPTIONS.map((o) => (
            <Chip key={o.key} on={scope === o.key} label={o.label} onPress={() => pickScope(o.key)} />
          ))}
        </View>
        {persons.length ? (
          <>
            <Text style={hint}>или лично:</Text>
            <View style={s.row}>
              {persons.map((p) => (
                <Chip key={p.id} on={scope === 'personal' && personIds.includes(p.id)} label={p.name} onPress={() => togglePerson(p.id)} />
              ))}
            </View>
          </>
        ) : null}
      </View>

      {/* Форма и вещество */}
      <View style={card}>
        <STitle text="Форма и вещество" />
        <Label text="Форма" />
        <View style={s.row}>
          {FORM_OPTIONS.map((f) => (
            <Chip key={f} on={form === f} label={f} onPress={() => pickForm(f)} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 9 }}>
          <View style={{ flex: 1 }}><Label text="Количество" /><TextInput style={s.input} value={packQty} onChangeText={setPackQty} placeholder="10" keyboardType="numeric" /></View>
          <View style={{ width: 100 }}><Label text="Единица" /><TextInput style={s.input} value={packUnit} onChangeText={setPackUnit} placeholder="мл" /></View>
        </View>
        <View style={{ flexDirection: 'row', gap: 9 }}>
          <View style={{ flex: 1 }}><Label text="Действующее вещество" /><TextInput style={s.input} value={ingredient} onChangeText={setIngredient} placeholder="вещество" /></View>
          <View style={{ width: 110 }}><Label text="Дозировка (обычная)" /><TextInput style={s.input} value={dosage} onChangeText={setDosage} placeholder="2%" /></View>
        </View>
      </View>

      {/* Замена */}
      <View style={card}>
        <STitle text="Замена / аналог" />
        {replMed ? (
          <View style={{ backgroundColor: colors.tint, borderRadius: 11, padding: 11 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
              <Text style={{ flex: 1, fontWeight: '600', color: colors.text }}>{replMed.name}</Text>
              <Pressable onPress={() => setReplMed(null)}><Text style={{ color: colors.danger, fontSize: 13 }}>убрать</Text></Pressable>
            </View>
            <View style={s.row}>
              {REPLACEMENT_OPTIONS.map((o) => (
                <Chip key={o.key} on={replKind === o.key} label={o.label} onPress={() => setReplKind(o.key)} />
              ))}
            </View>
          </View>
        ) : replPicker ? (
          <View>
            <TextInput style={s.input} value={replFilter} onChangeText={setReplFilter} placeholder="поиск по названию" autoFocus />
            {replList.map((m) => (
              <Pressable key={m.id} onPress={() => { setReplMed({ id: m.id, name: m.name }); setReplPicker(false); setReplFilter(''); }} style={{ paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#eef4f1' }}>
                <Text style={{ color: colors.text }}>{m.name}</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => setReplPicker(false)} style={{ paddingVertical: 8, alignItems: 'center' }}><Text style={{ color: colors.muted }}>отмена</Text></Pressable>
          </View>
        ) : (
          <Pressable style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start' }]} onPress={() => setReplPicker(true)}><Text style={{ color: colors.primary }}>＋ выбрать из списка</Text></Pressable>
        )}
      </View>

      {/* Для чего и как */}
      <View style={card}>
        <STitle text="Для чего и как" />
        <Label text="Что это и зачем" />
        <Text style={hint}>Коротко: что за средство и как помогает. Это описание видно везде, где встречается препарат.</Text>
        <TextInput
          style={[s.input, taBig]}
          value={description}
          onChangeText={setDescription}
          placeholder="напр.: сосудосуживающее — сужает сосуды, спадает отёк, проходит заложенность; не дольше 7 дней"
          multiline
        />
        <Label text="Для чего используется" />
        <TextInput style={s.input} value={purpose} onChangeText={setPurpose} placeholder="напр.: насморк, заложенность" />
        <Label text="Схема применения" />
        <TextInput style={[s.input, ta]} value={rules} onChangeText={setRules} placeholder="напр.: по 1 впрыску в каждый ход 2 раза в день" multiline />
      </View>

      {/* Мои заметки — личный опыт */}
      <View style={card}>
        <STitle text="Мои заметки" />
        <Text style={hint}>Личное и по памяти: как переносится (крупная/горькая таблетка, надо много запивать), как реагируют дети, что хорошо помогает, а что не очень.</Text>
        <TextInput
          style={[s.input, taBig]}
          value={notes}
          onChangeText={setNotes}
          placeholder="напр.: горькая, Оля пьёт плохо — запивать соком; хорошо снимает заложенность, а Петя почти не реагирует"
          multiline
        />
      </View>

      {/* Правила проверок — только для постоянного запаса */}
      {kind === 'maintained' ? (
        <View style={card}>
          <STitle text="Правила проверок" />
          <RuleRow title="Всегда иметь запас" value={keepStock} onChange={setKeepStock} num={stockTarget} onNum={setStockTarget} numLabel="закр." />
          <RuleRow title="Проверять срок годности" value={checkExpiry} onChange={setCheckExpiry} num={expiryWarn} onNum={setExpiryWarn} numLabel="мес" />
          <RuleRow title="Проверять после вскрытия" value={checkAfterOpen} onChange={setCheckAfterOpen} num={openLifeDays} onNum={setOpenLifeDays} numLabel="дн" />
          <RuleRow title="Сверять остаток" value={checkUsage} onChange={setCheckUsage} num={usageDays} onNum={setUsageDays} numLabel="дн" />
          <RuleRow title="Важно при болезни (по схеме)" value={schemeLinked} onChange={setSchemeLinked} num={illnessDays} onNum={setIllnessDays} numLabel="дн" />
        </View>
      ) : null}

      {/* Упаковки */}
      <View style={card}>
        <STitle text={`Упаковки · ${pkgs.filter((p) => !p._del).length}`} />
        {pkgs.map((p, i) => p._del ? null : (
          <View key={p.id ?? `new${i}`} style={pkgBox}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>
                {p._new ? 'Новая упаковка' : `Упаковка ${i + 1}`}
                {p.stock_state ? <Text style={{ color: stockMeta(p.stock_state).color, fontWeight: '700' }}>  · {stockMeta(p.stock_state).label}</Text> : null}
              </Text>
              <Pressable onPress={() => setPkg(i, { _del: true })}><Text style={{ color: colors.danger, fontSize: 12 }}>удалить</Text></Pressable>
            </View>
            <View style={[s.row, { marginBottom: 6 }]}>
              {STOCK_STATES.map((st) => (
                <Chip key={st.key} on={p.stock_state === st.key} label={st.label} onPress={() => setPkg(i, { stock_state: st.key })} />
              ))}
            </View>
            <View style={[s.row, { marginBottom: 6 }]}>
              {places.map((pl) => (
                <Chip key={pl.id} on={p.storage_place_id === pl.id} label={pl.name} onPress={() => setPkg(i, { storage_place_id: p.storage_place_id === pl.id ? null : pl.id })} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><Label text="Срок годности" /><TextInput style={s.input} value={p.expiryStr} onChangeText={(t) => setPkg(i, { expiryStr: t })} placeholder="05.2027" /></View>
              <View style={{ flex: 1 }}><Label text="Дата вскрытия" /><TextInput style={s.input} value={p.openedStr} onChangeText={(t) => setPkg(i, { openedStr: t })} placeholder="закрыт" /></View>
            </View>
            <Label text="Дозировка этой упаковки" />
            <TextInput style={s.input} value={p.dosage} onChangeText={(t) => setPkg(i, { dosage: t })} placeholder={dosage || '—'} />
          </View>
        ))}
        <Pressable style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start', marginTop: 4 }]} onPress={addPkgRow}><Text style={{ color: colors.primary }}>＋ Добавить упаковку</Text></Pressable>
      </View>

      <Pressable style={[s.btn, { marginTop: 6 }]} onPress={save} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Сохранить</Text>}
      </Pressable>
      <Pressable style={[s.btnGhost, { marginTop: 10 }]} onPress={onClose} disabled={busy}><Text style={{ color: colors.text }}>Отмена</Text></Pressable>
    </ScrollView>
  );
}

// ---------- Мелкие компоненты ----------

function STitle({ text }: { text: string }) {
  return <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primaryDark, marginBottom: 9 }}>{text}</Text>;
}
function Label({ text, req }: { text: string; req?: boolean }) {
  return <Text style={s.muted}>{text}{req ? <Text style={{ color: colors.primary }}>  ·  обязательно</Text> : null}</Text>;
}
function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipActive]}>
      <Text style={{ color: on ? '#fff' : colors.text }}>{label}</Text>
    </Pressable>
  );
}
function RuleRow({
  title, value, onChange, num, onNum, numLabel,
}: { title: string; value: boolean; onChange: (v: boolean) => void; num: string; onNum: (v: string) => void; numLabel: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f0f4f2' }}>
      <Text style={{ flex: 1, fontSize: 13.5, color: colors.text }}>{title}</Text>
      {value ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <TextInput style={[s.input, { width: 52, paddingVertical: 6, textAlign: 'center' }]} value={num} onChangeText={onNum} keyboardType="numeric" />
          <Text style={{ color: colors.muted, fontSize: 12 }}>{numLabel}</Text>
        </View>
      ) : null}
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: '#cdd8d2' }} thumbColor="#fff" />
    </View>
  );
}

const card = { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 13, marginBottom: 10 };
const pkgBox = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 11, marginBottom: 8, backgroundColor: '#fbfdfc' };
const ta = { minHeight: 44, textAlignVertical: 'top' as const };
const taBig = { minHeight: 84, textAlignVertical: 'top' as const };
const hint = { fontSize: 11, color: colors.muted, marginTop: 4 };
const viewText = { fontSize: 14, color: colors.text, marginTop: 2, marginBottom: 6 };
