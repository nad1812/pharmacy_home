import { View, Text } from 'react-native';
import { s } from '../theme';

export default function SymptomsTab() {
  return (
    <View style={[s.screen, s.pad, { justifyContent: 'center', alignItems: 'center' }]}>
      <Text style={s.h1}>Симптомы</Text>
      <Text style={[s.muted, { textAlign: 'center' }]}>
        Скоро: помощь при симптоме — кто, что происходит, что обычно используем, что было раньше.
      </Text>
    </View>
  );
}
