import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Alert, ActivityIndicator } from 'react-native';
import type { Person, MedicineCategory } from '../types';
import { listCategories, addCategory, renameCategory, deleteCategory, seedDefaultCategories, listMedicines } from '../lib/db';
import { s, colors } from '../theme';

const shadow = {
  shadowColor: '#1f3c30',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
};

export default function CategoriesScreen({ me, onClose }: { me: Person; onClose: () => void }) {
  const [cats, setCats] = useState<MedicineCategory[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, meds] = await Promise.all([listCategories(me.family_id), listMedicines(me.family_id)]);
      setCats(c);
      const cnt: Record<string, number> = {};
      for (const m of meds) for (const cat of m.categories ?? []) cnt[cat.id] = (cnt[cat.id] ?? 0) + 1;
      setCounts(cnt);
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => {
    load();
  }, [load]);

  async function add() {
    const n = newName.trim();
    if (!n) return;
    setBusy(true);
    try {
      await addCategory(me.family_id, n);
      setNewName('');
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function seed() {
    setBusy(true);
    try {
      const n = await seedDefaultCategories(me.family_id);
      await load();
      Alert.alert('Готово', n ? `Добавлено категорий: ${n}` : 'Все стандартные уже есть.');
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  function askDelete(c: MedicineCategory) {
    const used = counts[c.id] ?? 0;
    Alert.alert(
      'Удалить категорию?',
      `«${c.name}»${used ? ` — она снимется у ${used} средств(а)` : ''}.`,
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Удалить', style: 'destructive', onPress: () => doDelete(c.id) },
      ],
    );
  }

  async function doDelete(id: string) {
    try {
      await deleteCategory(id);
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
  }

  async function saveRename() {
    const n = editName.trim();
    if (!editId || !n) {
      setEditId(null);
      return;
    }
    try {
      await renameCategory(editId, n);
      setEditId(null);
      setEditName('');
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    }
  }

  return (
    <View style={s.screen}>
      {/* Шапка */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 8,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          backgroundColor: '#fff',
        }}
      >
        <Pressable onPress={onClose} style={{ padding: 6 }}>
          <Text style={{ color: colors.primary, fontSize: 16 }}>‹ Аптечка</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 28 }}>
        <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text, marginBottom: 4 }}>Категории средств</Text>
        <Text style={[s.muted, { marginBottom: 14 }]}>Группы средств для фильтра в аптечке. У средства их может быть несколько.</Text>

        {/* Добавить */}
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <TextInput
            style={[s.input, { flex: 1, marginBottom: 0 }]}
            value={newName}
            onChangeText={setNewName}
            placeholder="новая категория (например, для горла)"
            onSubmitEditing={add}
          />
          <Pressable style={[s.btn, { justifyContent: 'center', paddingHorizontal: 18 }]} onPress={add} disabled={busy}>
            <Text style={s.btnText}>＋</Text>
          </Pressable>
        </View>

        <Pressable style={[s.btnGhost, { marginBottom: 16 }]} onPress={seed} disabled={busy}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Добавить стандартные</Text>
        </Pressable>

        {loading && cats.length === 0 ? <ActivityIndicator /> : null}
        {!loading && cats.length === 0 ? (
          <Text style={s.muted}>Пока нет категорий. Добавь свои или нажми «Добавить стандартные».</Text>
        ) : null}

        {cats.map((c) => (
          <View key={c.id} style={[s.card, shadow, { paddingVertical: 12 }]}>
            {editId === c.id ? (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} value={editName} onChangeText={setEditName} autoFocus />
                <Pressable style={[s.btn, { paddingHorizontal: 14, justifyContent: 'center' }]} onPress={saveRename}>
                  <Text style={s.btnText}>ОК</Text>
                </Pressable>
                <Pressable onPress={() => setEditId(null)} style={{ padding: 6 }}>
                  <Text style={{ color: colors.muted }}>отмена</Text>
                </Pressable>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{c.name}</Text>
                  <Text style={{ fontSize: 12, color: colors.muted, marginTop: 2 }}>
                    {counts[c.id] ? `${counts[c.id]} средств(а)` : 'пока не используется'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setEditId(c.id);
                    setEditName(c.name);
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 6 }}
                >
                  <Text style={{ color: colors.primary }}>переименовать</Text>
                </Pressable>
                <Pressable onPress={() => askDelete(c)} style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
                  <Text style={{ color: colors.danger, fontSize: 18 }}>✕</Text>
                </Pressable>
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
