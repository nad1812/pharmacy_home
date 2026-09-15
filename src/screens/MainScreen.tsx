import { useState } from 'react';
import { View, Text, Pressable, SafeAreaView } from 'react-native';
import type { Person } from '../types';
import { s, colors } from '../theme';
import HomeScreen from './HomeScreen';
import PharmacyTab from './PharmacyTab';
import SchemesScreen from './SchemesScreen';
import EpisodesTab from './EpisodesTab';
import FamilyTab from './FamilyTab';
import SymptomsTab from './SymptomsTab';

type Tab = 'home' | 'pharmacy' | 'schemes' | 'episodes';
type Overlay = null | 'family' | 'symptoms';

const TABS: [Tab, string][] = [
  ['home', '🏠 Главная'],
  ['pharmacy', '💊 Аптечка'],
  ['schemes', '📋 Схемы'],
  ['episodes', '🤒 Эпизоды'],
];

export default function MainScreen({ me }: { me: Person }) {
  const [tab, setTab] = useState<Tab>('home');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [pharmacyAutoAdd, setPharmacyAutoAdd] = useState(false);
  const [episodesAutoStart, setEpisodesAutoStart] = useState(false);

  if (overlay) {
    return (
      <SafeAreaView style={s.screen}>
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
          <Pressable onPress={() => setOverlay(null)} style={{ padding: 6 }}>
            <Text style={{ color: colors.primary, fontSize: 16 }}>‹ Назад</Text>
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>
          {overlay === 'family' ? <FamilyTab me={me} /> : <SymptomsTab />}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen}>
      <View style={{ flex: 1 }}>
        {tab === 'home' && (
          <HomeScreen
            me={me}
            onNewEpisode={() => {
              setEpisodesAutoStart(true);
              setTab('episodes');
            }}
            onAddMedicine={() => {
              setPharmacyAutoAdd(true);
              setTab('pharmacy');
            }}
            onOpenPharmacy={() => setTab('pharmacy')}
            onOpenSchemes={() => setTab('schemes')}
            onOpenEpisodes={() => setTab('episodes')}
            onOpenFamily={() => setOverlay('family')}
            onOpenSymptoms={() => setOverlay('symptoms')}
          />
        )}
        {tab === 'pharmacy' && (
          <PharmacyTab me={me} autoAdd={pharmacyAutoAdd} onAutoAddHandled={() => setPharmacyAutoAdd(false)} />
        )}
        {tab === 'schemes' && <SchemesScreen me={me} />}
        {tab === 'episodes' && (
          <EpisodesTab me={me} autoStart={episodesAutoStart} onAutoStartHandled={() => setEpisodesAutoStart(false)} />
        )}
      </View>

      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: '#fff' }}>
        {TABS.map(([key, label]) => (
          <Pressable key={key} onPress={() => setTab(key)} style={{ flex: 1, paddingVertical: 12, alignItems: 'center' }}>
            <Text style={[{ color: tab === key ? colors.primary : colors.muted, fontSize: 12 }, tab === key && s.bold]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}
