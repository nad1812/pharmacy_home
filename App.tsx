import { useCallback, useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { getMyPerson } from './src/lib/db';
import type { Person } from './src/types';
import AuthScreen from './src/screens/AuthScreen';
import OnboardingScreen from './src/screens/OnboardingScreen';
import MainScreen from './src/screens/MainScreen';
import { s } from './src/theme';

function Center() {
  return (
    <View style={[s.screen, { justifyContent: 'center', alignItems: 'center' }]}>
      <ActivityIndicator />
    </View>
  );
}

function Gate() {
  const { session, loading } = useAuth();
  const [person, setPerson] = useState<Person | null>(null);
  const [checked, setChecked] = useState(false);

  const loadPerson = useCallback(async () => {
    setChecked(false);
    try {
      setPerson(await getMyPerson());
    } catch {
      setPerson(null);
    } finally {
      setChecked(true);
    }
  }, []);

  useEffect(() => {
    if (session) {
      loadPerson();
    } else {
      setPerson(null);
      setChecked(false);
    }
  }, [session, loadPerson]);

  if (loading) return <Center />;
  if (!session) return <AuthScreen />;
  if (!checked) return <Center />;
  if (!person) return <OnboardingScreen onDone={loadPerson} />;
  return <MainScreen me={person} />;
}

export default function App() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Gate />
    </AuthProvider>
  );
}
