import { useState } from 'react';
import { View, Text, Pressable, SafeAreaView } from 'react-native';
import type { Person } from '../types';
import { s, colors } from '../theme';
import HomeScreen from './HomeScreen';
import PharmacyTab from './PharmacyTab';
import IllnessScreen from './IllnessScreen';
import EpisodesTab from './EpisodesTab';
import FamilyTab from './FamilyTab';
import SymptomsTab from './SymptomsTab';
import AnalyticsScreen from './AnalyticsScreen';

type Tab = 'home' | 'pharmacy' | 'schemes' | 'analytics';
type Overlay = null | 'family' | 'symptoms' | 'episodes';

const TABS: [Tab, string][] = [
  ['home', '🏠 Главная'],
  ['pharmacy', '💊 Аптечка'],
  ['schemes', '🤒 Болезни'],
  ['analytics', '📊 Аналитика'],
];

export default function MainScreen({ me }: { me: Person }) {
  const [tab, setTab] = useState<Tab>('home');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [pharmacyAutoAdd, setPharmacyAutoAdd] = useState(false);
  const [pharmacyAutoBuy, setPharmacyAutoBuy] = useState(false);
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
          {overlay === 'family' ? (
            <FamilyTab me={me} />
          ) : overlay === 'symptoms' ? (
            <SymptomsTab me={me} />
          ) : (
            <EpisodesTab me={me} autoStart={episodesAutoStart} onAutoStartHandled={() => setEpisodesAutoStart(false)} />
          )}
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
              setOverlay('episodes');
            }}
            onAddMedicine={() => {
              setPharmacyAutoAdd(true);
              setTab('pharmacy');
            }}
            onOpenPurchase={() => {
              setPharmacyAutoBuy(true);
              setTab('pharmacy');
            }}
            onOpenPharmacy={() => setTab('pharmacy')}
            onOpenSchemes={() => setTab('schemes')}
            onOpenEpisodes={() => setOverlay('episodes')}
            onOpenFamily={() => setOverlay('family')}
            onOpenSymptoms={() => setOverlay('symptoms')}
          />
        )}
        {tab === 'pharmacy' && (
          <PharmacyTab
            me={me}
            autoAdd={pharmacyAutoAdd}
            onAutoAddHandled={() => setPharmacyAutoAdd(false)}
            autoBuy={pharmacyAutoBuy}
            onAutoBuyHandled={() => setPharmacyAutoBuy(false)}
          />
        )}
        {tab === 'schemes' && <IllnessScreen me={me} />}
        {tab === 'analytics' && <AnalyticsScreen me={me} />}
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
