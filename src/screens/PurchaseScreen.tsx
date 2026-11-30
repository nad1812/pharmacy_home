import { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Alert, ActivityIndicator } from 'react-native';
import type { Person, Medicine, PackageRow, StoragePlace } from '../types';
import {
  listMedicines, listPackages, listFamilyMembers, listStoragePlaces, recordPurchase,
} from '../lib/db';
import type { PurchaseLine } from '../lib/db';
import { computeAudit, buyReasonLabel } from '../lib/audit';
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
function intOr(v: string, def: number): number {
  const n = parseInt(v.trim(), 10);
  return Number.isNaN(n) ? def : n;
}

type Line = {
  medicineId: string;
  name: string;
  dosageUsual: string;
  reason?: string;
  checked: boolean;
  price: string;
  qty: string;
  expiry: string;
  dosage: string;
  storagePlaceId: string | null;
  isAnalog?: boolean;
  analogName?: string;
};

export default function PurchaseScreen({ me, onClose }: { me: Person; onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [purchasedAt, setPurchasedAt] = useState(new Date().toISOString().slice(0, 10));
  const [buyerId, setBuyerId] = useState<string | null>(me.id);
  const enteredById = me.id; // всегда тот, кто вошёл (ответственный за ввод)
  const [lines, setLines] = useState<Line[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [places, setPlaces] = useState<StoragePlace[]>([]);
  const [allMeds, setAllMeds] = useState<Medicine[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [meds, packages, ppl, plc] = await Promise.all([
          listMedicines(me.family_id),
          listPackages(me.family_id),
          listFamilyMembers(me.family_id).catch(() => [] as Person[]),
          listStoragePlaces(me.family_id).catch(() => [] as StoragePlace[]),
        ]);
        setAllMeds(meds);
        setPersons(ppl);
        setPlaces(plc);
        const audit = computeAudit(meds, packages, new Date().toISOString().slice(0, 10));
        setLines(audit.toBuy.map((b) => ({
          medicineId: b.medicineId,
          name: b.name,
          dosageUsual: b.dosage ?? '',
          reason: buyReasonLabel(b.reason),
          checked: true,
          price: '',
          qty: String(b.count || 1),
          expiry: '',
          dosage: b.dosage ?? '',
          storagePlaceId: null,
        })));
      } catch (e: any) {
        Alert.alert('Ошибка', e?.message ?? String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [me.family_id, me.id]);

  function setLine(i: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  function addMed(m: Medicine) {
    setLines((prev) => {
      if (prev.some((l) => l.medicineId === m.id)) return prev;
      return [...prev, {
        medicineId: m.id, name: m.name, dosageUsual: m.dosage ?? '', checked: true,
        price: '', qty: '1', expiry: '', dosage: m.dosage ?? '', storagePlaceId: null,
      }];
    });
    setPickerOpen(false);
    setFilter('');
  }
  function addAnalog(i: number) {
    setLines((prev) => {
      const src = prev[i];
      if (!src) return prev;
      const copy = [...prev];
      copy.splice(i + 1, 0, {
        medicineId: src.medicineId, name: src.name, dosageUsual: src.dosageUsual,
        checked: true, price: '', qty: '1', expiry: '', dosage: '',
        storagePlaceId: src.storagePlaceId, isAnalog: true, analogName: '',
      });
      return copy;
    });
  }
  function removeLine(i: number) {
    setLines((prev) => prev.filter((_, idx) => idx !== i));
  }

  const chosen = lines.filter((l) => l.checked);
  const total = useMemo(
    () => chosen.reduce((sum, l) => sum + (numOrNull(l.price) ?? 0) * intOr(l.qty, 1), 0),
    [chosen],
  );

  async function save() {
    if (chosen.length === 0) { Alert.alert('Ничего не выбрано', 'Отметь, что покупаешь.'); return; }
    setBusy(true);
    try {
      const payload: PurchaseLine[] = chosen.map((l) => ({
        medicineId: l.medicineId,
        dosage: l.dosage.trim() || null,
        price: numOrNull(l.price),
        qty: intOr(l.qty, 1),
        expiry: parseDateLoose(l.expiry),
        storagePlaceId: l.storagePlaceId,
        note: l.isAnalog ? ('полный аналог' + (l.analogName?.trim() ? `: ${l.analogName.trim()}` : '')) : null,
      }));
      await recordPurchase(me.family_id, {
        buyerId,
        enteredById,
        purchasedAt: parseDateLoose(purchasedAt) ?? new Date().toISOString().slice(0, 10),
        lines: payload,
      });
      Alert.alert('Готово', `Записано: ${chosen.length} поз. Упаковки добавлены, запас пополнен.`);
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

  const pickList = allMeds
    .filter((m) => !lines.some((l) => l.medicineId === m.id))
    .filter((m) => (filter.trim() ? m.name.toLowerCase().includes(filter.trim().toLowerCase()) : true))
    .slice(0, 30);

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ padding: 16, paddingBottom: 28 }}>
      <Pressable onPress={onClose} style={{ marginBottom: 8 }}><Text style={{ color: colors.muted }}>‹ Аптечка</Text></Pressable>
      <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, marginBottom: 12 }}>Покупка</Text>

      <View style={card}>
        <Label text="Дата покупки" />
        <TextInput style={s.input} value={purchasedAt} onChangeText={setPurchasedAt} placeholder="дд.мм.гггг" />
        {persons.length ? (
          <>
            <Label text="Кто покупал" />
            <View style={s.row}>
              {persons.map((p) => <Chip key={p.id} on={buyerId === p.id} label={p.name} onPress={() => setBuyerId(buyerId === p.id ? null : p.id)} />)}
            </View>
            <Label text="Кто вводил" />
            <Text style={{ color: colors.text, paddingVertical: 6 }}>{me.name} · ответственный (всегда вошедший)</Text>
          </>
        ) : null}
      </View>

      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primaryDark, marginBottom: 4, marginLeft: 2 }}>Что покупаем</Text>
      <Text style={[s.muted, { marginBottom: 8, marginLeft: 2, fontSize: 11.5 }]}>Отметь, что берёшь сейчас. Невыбранные останутся в «Надо докупить».</Text>
      {lines.length === 0 ? (
        <Text style={[s.muted, { marginBottom: 10 }]}>Список докупки пуст. Добавь средство ниже.</Text>
      ) : null}

      {lines.map((l, i) => (
        <View key={i} style={[card, !l.checked && { opacity: 0.55 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => setLine(i, { checked: !l.checked })} style={[cbx, l.checked ? cbxOn : cbxOff]}>
              {l.checked ? <Text style={{ color: '#fff', fontWeight: '800' }}>✓</Text> : null}
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
                {l.name}{l.isAnalog ? <Text style={{ color: '#33507e' }}>  · аналог</Text> : null}
              </Text>
              {l.reason ? <Text style={{ fontSize: 11.5, color: colors.warn, fontWeight: '600' }}>{l.reason}</Text> : null}
            </View>
            {l.isAnalog ? (
              <Pressable onPress={() => removeLine(i)} hitSlop={6}><Text style={{ color: colors.danger, fontSize: 12 }}>убрать</Text></Pressable>
            ) : (
              <Pressable onPress={() => addAnalog(i)} hitSlop={6}><Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>＋ аналог</Text></Pressable>
            )}
          </View>

          {l.checked ? (
            <View style={{ marginTop: 9 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}><Label text="Цена, ₽" /><TextInput style={s.input} value={l.price} onChangeText={(t) => setLine(i, { price: t })} placeholder="—" keyboardType="numeric" /></View>
                <View style={{ width: 66 }}><Label text="Шт" /><TextInput style={s.input} value={l.qty} onChangeText={(t) => setLine(i, { qty: t })} placeholder="1" keyboardType="numeric" /></View>
                <View style={{ flex: 1 }}><Label text="Срок годн." /><TextInput style={s.input} value={l.expiry} onChangeText={(t) => setLine(i, { expiry: t })} placeholder="мм.гггг" /></View>
              </View>
              <Label text="Дозировка (если аналог — поменяй)" />
              <TextInput style={s.input} value={l.dosage} onChangeText={(t) => setLine(i, { dosage: t })} placeholder={l.dosageUsual || '—'} />
              {l.isAnalog ? (
                <>
                  <Label text="Марка / название аналога (необязательно)" />
                  <TextInput style={s.input} value={l.analogName ?? ''} onChangeText={(t) => setLine(i, { analogName: t })} placeholder="напр. Бурбус" />
                </>
              ) : null}
              {places.length ? (
                <>
                  <Label text="Куда положим" />
                  <View style={s.row}>
                    {places.map((pl) => <Chip key={pl.id} on={l.storagePlaceId === pl.id} label={pl.name} onPress={() => setLine(i, { storagePlaceId: l.storagePlaceId === pl.id ? null : pl.id })} />)}
                  </View>
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      ))}

      {/* Добавить, чего нет в списке */}
      {pickerOpen ? (
        <View style={card}>
          <TextInput style={s.input} value={filter} onChangeText={setFilter} placeholder="поиск средства" autoFocus />
          {pickList.map((m) => (
            <Pressable key={m.id} onPress={() => addMed(m)} style={{ paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#eef4f1' }}>
              <Text style={{ color: colors.text }}>{m.name}</Text>
              {m.dosage || m.form ? <Text style={{ color: colors.muted, fontSize: 12 }}>{[m.dosage, m.form].filter(Boolean).join(' · ')}</Text> : null}
            </Pressable>
          ))}
          <Pressable onPress={() => { setPickerOpen(false); setFilter(''); }} style={{ paddingVertical: 8, alignItems: 'center' }}><Text style={{ color: colors.muted }}>отмена</Text></Pressable>
        </View>
      ) : (
        <Pressable style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start', marginBottom: 10 }]} onPress={() => setPickerOpen(true)}>
          <Text style={{ color: colors.primary }}>＋ Купить то, чего нет в списке</Text>
        </Pressable>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#eef5f1', borderColor: '#cfe0d8', borderWidth: 1, borderRadius: 13, padding: 12, marginTop: 4 }}>
        <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>К оплате</Text>
        <Text style={{ fontSize: 17, fontWeight: '800', color: colors.primaryDark }}>{total ? `${total} ₽` : '—'}</Text>
      </View>

      <Pressable style={[s.btn, { marginTop: 10 }]} onPress={save} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Записать покупку</Text>}
      </Pressable>
      <Pressable style={[s.btnGhost, { marginTop: 10 }]} onPress={onClose} disabled={busy}><Text style={{ color: colors.text }}>Отмена</Text></Pressable>
      <Text style={hint}>Покупка добавит упаковки к средствам (старое не трётся), пополнит запас и снимет «надо докупить». Цена и дата — в историю расходов.</Text>
    </ScrollView>
  );
}

function Label({ text }: { text: string }) {
  return <Text style={s.muted}>{text}</Text>;
}
function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipActive]}>
      <Text style={{ color: on ? '#fff' : colors.text }}>{label}</Text>
    </Pressable>
  );
}

const card = { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 13, marginBottom: 10 };
const hint = { fontSize: 11, color: colors.muted, marginTop: 10, lineHeight: 16 };
const cbx = { width: 24, height: 24, borderRadius: 7, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 2 };
const cbxOn = { backgroundColor: colors.primary, borderColor: colors.primary };
const cbxOff = { borderColor: '#c3d3cb' };
