import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Alert, ActivityIndicator, Switch } from 'react-native';
import type {
  Person, StockState, StoragePlace, MedicineAudience, MedicineSection, PackageKind, MedicineCategory, Medicine, ReplacementKind,
} from '../types';
import {
  STOCK_STATES, AUDIENCE_OPTIONS, SECTION_OPTIONS, KIND_OPTIONS, FORM_OPTIONS, REPLACEMENT_OPTIONS, unitForForm,
} from '../types';
import {
  listStoragePlaces, addStoragePlace, listCategories, addCategory, listMedicines, createMedicinePackage,
} from '../lib/db';
import { s, colors } from '../theme';

// «05.2027», «2027-05», «2027-05-01», «01.05.2027» → YYYY-MM-DD | null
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

export default function AddMedicineScreen({ me, onClose }: { me: Person; onClose: () => void }) {
  // Средство
  const [name, setName] = useState('');
  const [section, setSection] = useState<MedicineSection>('medicine');
  const [audience, setAudience] = useState<MedicineAudience | null>(null);
  const [categories, setCategories] = useState<MedicineCategory[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [newCat, setNewCat] = useState('');
  const [form, setForm] = useState('');
  const [ingredient, setIngredient] = useState('');
  const [dosage, setDosage] = useState('');
  const [purpose, setPurpose] = useState('');
  const [rules, setRules] = useState('');
  const [description, setDescription] = useState('');
  // Замена
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [replPicker, setReplPicker] = useState(false);
  const [replFilter, setReplFilter] = useState('');
  const [replMed, setReplMed] = useState<{ id: string; name: string } | null>(null);
  const [replKind, setReplKind] = useState<ReplacementKind>('full');
  // Упаковка
  const [kind, setKind] = useState<PackageKind>('maintained');
  const [state, setState] = useState<StockState>('new');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('');
  const [places, setPlaces] = useState<StoragePlace[]>([]);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [newPlace, setNewPlace] = useState('');
  // Сроки и проверки
  const [expiry, setExpiry] = useState('');
  const [openLife, setOpenLife] = useState('');
  const [openedAt, setOpenedAt] = useState('');
  const [checkExpiry, setCheckExpiry] = useState(true);
  const [checkAfterOpen, setCheckAfterOpen] = useState(false);
  const [checkQuantity, setCheckQuantity] = useState(true);
  // Покупка
  const [price, setPrice] = useState('');
  const [purchasedAt, setPurchasedAt] = useState('');

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listStoragePlaces(me.family_id).then(setPlaces).catch(() => {});
    listCategories(me.family_id).then(setCategories).catch(() => {});
    listMedicines(me.family_id).then(setMedicines).catch(() => {});
  }, [me.family_id]);

  function pickForm(f: string) {
    const next = form === f ? '' : f;
    setForm(next);
    const u = unitForForm(next);
    if (u) setUnit(u);
  }

  async function save() {
    if (!name.trim()) {
      Alert.alert('Укажи название');
      return;
    }
    setBusy(true);
    try {
      let pid = placeId;
      if (!pid && newPlace.trim()) {
        const p = await addStoragePlace(me.family_id, newPlace.trim());
        pid = p.id;
      }
      const ids = [...categoryIds];
      if (newCat.trim()) {
        const c = await addCategory(me.family_id, newCat.trim());
        ids.push(c.id);
      }
      const res = await createMedicinePackage(me.family_id, me.id, {
        name: name.trim(),
        section,
        categoryIds: ids,
        audience,
        form: form || null,
        activeIngredient: ingredient.trim() || null,
        dosage: dosage.trim() || null,
        purpose: purpose.trim() || null,
        usageRules: rules.trim() || null,
        description: description.trim() || null,
        replacement: replMed ? { medicineId: replMed.id, kind: replKind } : null,
        kind,
        stock: state,
        quantity: quantity.trim() || null,
        quantityUnit: unit.trim() || null,
        storagePlaceId: pid,
        expiry: parseDateLoose(expiry),
        openLifeMonths: openLife.trim() ? parseInt(openLife, 10) || null : null,
        openedAt: parseDateLoose(openedAt),
        checkExpiry,
        checkAfterOpen,
        checkQuantity,
        price: price.trim() || null,
        purchasedAt: parseDateLoose(purchasedAt),
      });
      if (res.warning) Alert.alert('Готово', res.warning);
      onClose();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function addCatInline() {
    const n = newCat.trim();
    if (!n) return;
    try {
      const c = await addCategory(me.family_id, n);
      setCategories((prev) => [...prev, c]);
      setCategoryIds((prev) => [...prev, c.id]);
      setNewCat('');
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
  }

  const replList = medicines
    .filter((m) => (replFilter.trim() ? m.name.toLowerCase().includes(replFilter.trim().toLowerCase()) : true))
    .slice(0, 25);

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ padding: 16, paddingBottom: 28 }}>
      <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, marginBottom: 14 }}>Завести средство</Text>

      {/* ===== ЧАСТЬ 1 — СРЕДСТВО ===== */}
      <Part num="1" title="Средство" sub="в справочник" />

      <View style={card}>
        <Label text="Название" req />
        <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Мирамистин" />

        <Label text="Раздел" />
        <View style={s.row}>
          {SECTION_OPTIONS.map((o) => (
            <Chip key={o.key} on={section === o.key} label={o.label} onPress={() => setSection(o.key)} />
          ))}
        </View>

        <Label text="Категории (можно несколько)" />
        <View style={s.row}>
          {categories.map((c) => {
            const on = categoryIds.includes(c.id);
            return (
              <Chip
                key={c.id}
                on={on}
                label={c.name}
                onPress={() => setCategoryIds((prev) => (on ? prev.filter((x) => x !== c.id) : [...prev, c.id]))}
              />
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            style={[s.input, { flex: 1 }]}
            value={newCat}
            onChangeText={setNewCat}
            placeholder="…новая категория"
            onSubmitEditing={addCatInline}
          />
          <Pressable style={[s.btnGhost, { justifyContent: 'center', paddingHorizontal: 16 }]} onPress={addCatInline}>
            <Text style={{ color: colors.primary }}>＋</Text>
          </Pressable>
        </View>

        <Label text="Для кого" />
        <View style={s.row}>
          {AUDIENCE_OPTIONS.map((a) => (
            <Chip key={a.key} on={audience === a.key} label={a.label} onPress={() => setAudience(audience === a.key ? null : a.key)} />
          ))}
        </View>
      </View>

      <View style={card}>
        <STitle text="Форма и вещество" />
        <Label text="Форма" />
        <View style={s.row}>
          {FORM_OPTIONS.map((f) => (
            <Chip key={f} on={form === f} label={f} onPress={() => pickForm(f)} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 9 }}>
          <View style={{ flex: 1 }}>
            <Label text="Действующее вещество" />
            <TextInput style={s.input} value={ingredient} onChangeText={setIngredient} placeholder="бензилдиметил…" />
          </View>
          <View style={{ width: 110 }}>
            <Label text="Дозировка" />
            <TextInput style={s.input} value={dosage} onChangeText={setDosage} placeholder="0,01%" />
          </View>
        </View>
      </View>

      <View style={card}>
        <STitle text="Замена / аналог" />
        {replMed ? (
          <View>
            <View style={{ backgroundColor: colors.tint, borderRadius: 11, padding: 11, marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ flex: 1, fontWeight: '600', color: colors.text }}>{replMed.name}</Text>
                <Pressable onPress={() => setReplMed(null)}>
                  <Text style={{ color: colors.danger, fontSize: 13 }}>убрать</Text>
                </Pressable>
              </View>
              <View style={[s.row, { marginBottom: 0 }]}>
                {REPLACEMENT_OPTIONS.map((o) => (
                  <Chip key={o.key} on={replKind === o.key} label={o.label} onPress={() => setReplKind(o.key)} />
                ))}
              </View>
            </View>
          </View>
        ) : replPicker ? (
          <View>
            <TextInput style={s.input} value={replFilter} onChangeText={setReplFilter} placeholder="поиск по названию" autoFocus />
            {replList.length === 0 ? (
              <Text style={[s.muted, { marginBottom: 8 }]}>Ничего не найдено.</Text>
            ) : (
              replList.map((m) => (
                <Pressable
                  key={m.id}
                  onPress={() => {
                    setReplMed({ id: m.id, name: m.name });
                    setReplPicker(false);
                    setReplFilter('');
                  }}
                  style={{ paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#eef4f1' }}
                >
                  <Text style={{ color: colors.text }}>{m.name}</Text>
                  {m.dosage || m.form ? (
                    <Text style={{ color: colors.muted, fontSize: 12 }}>{[m.dosage, m.form].filter(Boolean).join(' · ')}</Text>
                  ) : null}
                </Pressable>
              ))
            )}
            <Pressable onPress={() => setReplPicker(false)} style={{ paddingVertical: 8, alignItems: 'center' }}>
              <Text style={{ color: colors.muted }}>отмена</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start' }]} onPress={() => setReplPicker(true)}>
            <Text style={{ color: colors.primary }}>＋ выбрать лекарство из списка</Text>
          </Pressable>
        )}
        <Text style={hint}>полный — то же вещество (взаимозаменяемы); частичный — та же задача, другое вещество</Text>
      </View>

      <View style={card}>
        <STitle text="Для чего и как" />
        <Label text="Для чего используется" />
        <TextInput style={s.input} value={purpose} onChangeText={setPurpose} placeholder="горло, антисептик" />
        <Label text="Правила применения" />
        <TextInput style={[s.input, ta]} value={rules} onChangeText={setRules} placeholder="3 раза в день после еды" multiline />
        <Label text="Описание — свои ощущения" />
        <TextInput style={[s.input, ta]} value={description} onChangeText={setDescription} placeholder="удобная насадка" multiline />
      </View>

      {/* ===== ЧАСТЬ 2 — ЭТА УПАКОВКА ===== */}
      <Part num="2" title="Эта упаковка" sub="в аптечку" />

      <View style={card}>
        <STitle text="Запас" />
        <Label text="Тип запаса" />
        <View style={s.row}>
          {KIND_OPTIONS.map((o) => (
            <Chip key={o.key} on={kind === o.key} label={o.label} onPress={() => setKind(o.key)} />
          ))}
        </View>

        <Label text="Состояние запаса" />
        <View style={s.row}>
          {STOCK_STATES.map((st) => (
            <Chip key={st.key} on={state === st.key} label={st.label} onPress={() => setState(st.key)} />
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 9 }}>
          <View style={{ flex: 1 }}>
            <Label text="Количество" />
            <TextInput style={s.input} value={quantity} onChangeText={setQuantity} placeholder="150" keyboardType="numeric" />
          </View>
          <View style={{ width: 92 }}>
            <Label text="Единица" />
            <TextInput style={s.input} value={unit} onChangeText={setUnit} placeholder="мл" />
          </View>
        </View>

        <Label text="Место хранения" />
        <View style={s.row}>
          {places.map((p) => (
            <Chip
              key={p.id}
              on={placeId === p.id}
              label={p.name}
              onPress={() => {
                setPlaceId(placeId === p.id ? null : p.id);
                setNewPlace('');
              }}
            />
          ))}
        </View>
        <TextInput
          style={s.input}
          value={newPlace}
          onChangeText={(t) => {
            setNewPlace(t);
            if (t) setPlaceId(null);
          }}
          placeholder="…или новое место (Холодильник)"
        />
      </View>

      <View style={[card, { borderColor: '#e7d7bf', backgroundColor: '#fdfaf4' }]}>
        <STitle text="Срок годности и проверки" />
        <View style={{ flexDirection: 'row', gap: 9 }}>
          <View style={{ flex: 1 }}>
            <Label text="Годен (запечатан)" />
            <TextInput style={s.input} value={expiry} onChangeText={setExpiry} placeholder="05.2027" />
          </View>
          <View style={{ width: 110 }}>
            <Label text="После вскрытия, мес" />
            <TextInput style={s.input} value={openLife} onChangeText={setOpenLife} placeholder="6" keyboardType="numeric" />
          </View>
        </View>
        <Label text="Дата вскрытия" />
        <TextInput style={s.input} value={openedAt} onChangeText={setOpenedAt} placeholder="пока не вскрыт" />

        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.warn, marginTop: 4, marginBottom: 2 }}>Проверки</Text>
        <CheckRow
          title="По сроку годности"
          desc="напомнить за полгода до конца"
          value={checkExpiry}
          onChange={setCheckExpiry}
        />
        <CheckRow
          title="После вскрытия"
          desc="напомнить через N мес от вскрытия"
          value={checkAfterOpen}
          onChange={setCheckAfterOpen}
        />
        <CheckRow
          title="По количеству"
          desc="следим по факту лечения (без даты)"
          value={checkQuantity}
          onChange={setCheckQuantity}
        />
      </View>

      <View style={card}>
        <STitle text="Покупка · необязательно" />
        <View style={{ flexDirection: 'row', gap: 9 }}>
          <View style={{ flex: 1 }}>
            <Label text="Цена, ₽" />
            <TextInput style={s.input} value={price} onChangeText={setPrice} placeholder="—" keyboardType="numeric" />
          </View>
          <View style={{ flex: 1 }}>
            <Label text="Дата покупки" />
            <TextInput style={s.input} value={purchasedAt} onChangeText={setPurchasedAt} placeholder="30.08.2026" />
          </View>
        </View>
        <Text style={hint}>попадёт в «Покупки» — для расходов и истории</Text>
      </View>

      <Pressable style={[s.btn, { marginTop: 6 }]} onPress={save} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Сохранить</Text>}
      </Pressable>
      <Pressable style={[s.btnGhost, { marginTop: 10 }]} onPress={onClose} disabled={busy}>
        <Text style={{ color: colors.text }}>Отмена</Text>
      </Pressable>
    </ScrollView>
  );
}

// ---------- Мелкие компоненты ----------

function Part({ num, title, sub }: { num: string; title: string; sub: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, marginBottom: 10 }}>
      <View style={{ width: 20, height: 20, borderRadius: 6, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{num}</Text>
      </View>
      <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primaryDark }}>{title}</Text>
      <Text style={{ fontSize: 11, color: colors.muted, marginLeft: 'auto' }}>{sub}</Text>
    </View>
  );
}

function STitle({ text }: { text: string }) {
  return <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primaryDark, marginBottom: 9 }}>{text}</Text>;
}

function Label({ text, req }: { text: string; req?: boolean }) {
  return (
    <Text style={s.muted}>
      {text}
      {req ? <Text style={{ color: colors.primary }}>  ·  обязательно</Text> : null}
    </Text>
  );
}

function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipActive]}>
      <Text style={{ color: on ? '#fff' : colors.text }}>{label}</Text>
    </Pressable>
  );
}

function CheckRow({
  title,
  desc,
  value,
  onChange,
}: {
  title: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, borderTopWidth: 1, borderTopColor: '#f0ece2' }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>{title}</Text>
        <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 1 }}>{desc}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: '#cdd8d2' }} thumbColor="#fff" />
    </View>
  );
}

const card = {
  backgroundColor: colors.card,
  borderRadius: 16,
  borderWidth: 1,
  borderColor: colors.border,
  padding: 13,
  marginBottom: 10,
};
const ta = { minHeight: 44, textAlignVertical: 'top' as const };
const hint = { fontSize: 11, color: colors.muted, marginTop: 4 };
