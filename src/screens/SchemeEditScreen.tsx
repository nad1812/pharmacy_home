import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import type {
  Person, Scheme, Symptom, SchemeItem, Medicine, EquivalentGroup, SchemeItemKind, SchemeItemStatus,
} from '../types';
import { SCHEME_ITEM_STATUSES, schemeStatusLabel, schemeItemLabel } from '../types';
import {
  listSymptoms, addSymptom, listSchemeSymptoms, addSchemeSymptom, removeSchemeSymptom,
  listSchemeItems, addSchemeItem, removeSchemeItem, listMedicines, listEquivalentGroups, createMedicine,
} from '../lib/db';
import { s, colors } from '../theme';

export default function SchemeEditScreen({
  me, scheme, onClose,
}: {
  me: Person;
  scheme: Scheme;
  onClose: () => void;
}) {
  const [linked, setLinked] = useState<{ linkId: string; symptom: Symptom }[]>([]);
  const [allSymptoms, setAllSymptoms] = useState<Symptom[]>([]);
  const [items, setItems] = useState<SchemeItem[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [groups, setGroups] = useState<EquivalentGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [newSymptom, setNewSymptom] = useState('');

  const [kind, setKind] = useState<SchemeItemKind>('medicine');
  const [medId, setMedId] = useState<string | null>(null);
  const [newMedName, setNewMedName] = useState('');
  const [newMedDosage, setNewMedDosage] = useState('');
  const [groupId, setGroupId] = useState<string | null>(null);
  const [actionText, setActionText] = useState('');
  const [status, setStatus] = useState<SchemeItemStatus>('usual');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [ls, all, its, meds, grs] = await Promise.all([
        listSchemeSymptoms(scheme.id),
        listSymptoms(me.family_id),
        listSchemeItems(scheme.id),
        listMedicines(me.family_id),
        listEquivalentGroups(me.family_id),
      ]);
      setLinked(ls);
      setAllSymptoms(all);
      setItems(its);
      setMedicines(meds);
      setGroups(grs);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id, scheme.id]);

  useEffect(() => {
    load();
  }, [load]);

  const linkedIds = new Set(linked.map((l) => l.symptom.id));
  const available = allSymptoms.filter((sy) => !linkedIds.has(sy.id));

  async function attachSymptom(symptomId: string) {
    setErr(null);
    try {
      await addSchemeSymptom(me.family_id, scheme.id, symptomId);
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    }
  }

  async function createAndAttach() {
    const name = newSymptom.trim();
    if (!name) return;
    setErr(null);
    try {
      const existing = allSymptoms.find((x) => x.name.toLowerCase() === name.toLowerCase());
      const sym = existing ?? (await addSymptom(me.family_id, name));
      if (!linkedIds.has(sym.id)) await addSchemeSymptom(me.family_id, scheme.id, sym.id);
      setNewSymptom('');
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    }
  }

  async function detachSymptom(linkId: string) {
    try {
      await removeSchemeSymptom(linkId);
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    }
  }

  async function addItem() {
    setErr(null);
    try {
      let value = '';
      if (kind === 'medicine') {
        if (medId) {
          value = medId;
        } else if (newMedName.trim()) {
          const med = await createMedicine(me.family_id, {
            name: newMedName.trim(),
            dosage: newMedDosage.trim() || undefined,
          });
          value = med.id;
        }
      } else if (kind === 'group') {
        value = groupId ?? '';
      } else {
        value = actionText.trim();
      }

      if (!value) {
        setErr(
          kind === 'action'
            ? 'Впиши действие'
            : kind === 'group'
              ? 'Выбери группу'
              : 'Выбери лекарство или впиши новое',
        );
        return;
      }

      await addSchemeItem(me.family_id, scheme.id, kind, value, status, note.trim() || null);
      setMedId(null);
      setGroupId(null);
      setActionText('');
      setNewMedName('');
      setNewMedDosage('');
      setNote('');
      setStatus('usual');
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    }
  }

  async function removeItem(id: string) {
    try {
      await removeSchemeItem(id);
      await load();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    }
  }

  const KINDS: [SchemeItemKind, string][] = [
    ['medicine', '💊 Лекарство'],
    ['group', '🔄 Группа'],
    ['action', '✋ Действие'],
  ];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <Text style={s.h1}>{scheme.name}</Text>
        <Pressable style={s.btnGhost} onPress={onClose}>
          <Text>Готово</Text>
        </Pressable>
      </View>
      <Text style={[s.muted, { marginBottom: 12 }]}>Что обычно делаем. Не назначение врача.</Text>

      {err ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{err}</Text> : null}
      {loading ? <ActivityIndicator /> : null}

      {/* Симптомы */}
      <Text style={s.h2}>Когда применять (симптомы)</Text>
      <View style={[s.row, { marginTop: 8 }]}>
        {linked.map((l) => (
          <Pressable key={l.linkId} onPress={() => detachSymptom(l.linkId)} style={[s.chip, s.chipActive]}>
            <Text style={{ color: '#fff' }}>{l.symptom.name}  ✕</Text>
          </Pressable>
        ))}
        {linked.length === 0 ? <Text style={s.muted}>Пока не выбраны.</Text> : null}
      </View>

      {available.length > 0 ? (
        <>
          <Text style={[s.muted, { marginTop: 8 }]}>Добавить из имеющихся:</Text>
          <View style={[s.row, { marginTop: 6 }]}>
            {available.map((sy) => (
              <Pressable key={sy.id} onPress={() => attachSymptom(sy.id)} style={s.chip}>
                <Text style={{ color: colors.text }}>+ {sy.name}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      <TextInput
        style={[s.input, { marginTop: 8 }]}
        value={newSymptom}
        onChangeText={setNewSymptom}
        placeholder="…или новый симптом (например, «горло»)"
        onSubmitEditing={createAndAttach}
      />
      <Pressable style={s.btnGhost} onPress={createAndAttach}>
        <Text>Добавить симптом</Text>
      </Pressable>

      {/* Пункты */}
      <Text style={[s.h2, { marginTop: 20 }]}>Что делаю</Text>
      {items.map((it) => (
        <View key={it.id} style={[s.card, { marginTop: 8 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={s.h2}>{schemeItemLabel(it)}</Text>
              <Text style={s.muted}>
                {schemeStatusLabel(it.status)}
                {it.note ? ` · ${it.note}` : ''}
              </Text>
            </View>
            <Pressable onPress={() => removeItem(it.id)} style={s.btnGhost}>
              <Text style={{ color: colors.danger }}>Удалить</Text>
            </Pressable>
          </View>
        </View>
      ))}
      {items.length === 0 ? <Text style={[s.muted, { marginTop: 6 }]}>Пунктов пока нет.</Text> : null}

      {/* Композер пункта */}
      <Text style={[s.h2, { marginTop: 20, marginBottom: 8 }]}>Добавить пункт</Text>
      <View style={s.row}>
        {KINDS.map(([k, label]) => (
          <Pressable key={k} onPress={() => setKind(k)} style={[s.chip, kind === k && s.chipActive]}>
            <Text style={{ color: kind === k ? '#fff' : colors.text }}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {kind === 'medicine' ? (
        <View style={{ marginTop: 8 }}>
          {medicines.length > 0 ? (
            <View style={s.row}>
              {medicines.map((m) => (
                <Pressable
                  key={m.id}
                  onPress={() => { setMedId(m.id); setNewMedName(''); setNewMedDosage(''); }}
                  style={[s.chip, medId === m.id && s.chipActive]}
                >
                  <Text style={{ color: medId === m.id ? '#fff' : colors.text }}>
                    {m.name}{m.dosage ? ` ${m.dosage}` : ''}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Text style={s.muted}>В аптечке лекарств пока нет — можно создать новое прямо здесь.</Text>
          )}
          <TextInput
            style={[s.input, { marginTop: 8 }]}
            value={newMedName}
            onChangeText={(t) => { setNewMedName(t); if (t) setMedId(null); }}
            placeholder="…или новое лекарство (название, напр. «Виферон»)"
          />
          {newMedName.trim() ? (
            <TextInput
              style={s.input}
              value={newMedDosage}
              onChangeText={setNewMedDosage}
              placeholder="дозировка — необязательно (напр. «200 мг»)"
            />
          ) : null}
          <Text style={s.muted}>Новое лекарство попадёт в справочник; в запас (аптечку) добавишь отдельно.</Text>
        </View>
      ) : null}

      {kind === 'group' ? (
        groups.length > 0 ? (
          <View style={[s.row, { marginTop: 8 }]}>
            {groups.map((g) => (
              <Pressable key={g.id} onPress={() => setGroupId(g.id)} style={[s.chip, groupId === g.id && s.chipActive]}>
                <Text style={{ color: groupId === g.id ? '#fff' : colors.text }}>{g.name}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text style={[s.muted, { marginTop: 8 }]}>Групп препаратов пока нет.</Text>
        )
      ) : null}

      {kind === 'action' ? (
        <TextInput
          style={[s.input, { marginTop: 8 }]}
          value={actionText}
          onChangeText={setActionText}
          placeholder="Действие (например, «промывание носа», «питьё»)"
        />
      ) : null}

      <Text style={[s.muted, { marginTop: 8 }]}>Как</Text>
      <View style={[s.row, { marginTop: 6 }]}>
        {SCHEME_ITEM_STATUSES.map((st) => (
          <Pressable key={st.key} onPress={() => setStatus(st.key)} style={[s.chip, status === st.key && s.chipActive]}>
            <Text style={{ color: status === st.key ? '#fff' : colors.text }}>{st.label}</Text>
          </Pressable>
        ))}
      </View>

      <TextInput
        style={[s.input, { marginTop: 8 }]}
        value={note}
        onChangeText={setNote}
        placeholder="Заметка (например, «на ночь») — необязательно"
      />

      <Pressable style={s.btn} onPress={addItem}>
        <Text style={s.btnText}>Добавить пункт</Text>
      </Pressable>
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}
