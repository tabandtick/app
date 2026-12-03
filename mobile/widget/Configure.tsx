// Choosing an Android widget's list: shown when it's added, and when it's held and
// reconfigured. A React Native screen of its own, outside the app's page.
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import type { WidgetConfigurationScreenProps } from 'react-native-android-widget';
import { look } from './handler';
import { chooseList, chosenList, Trouble, widgetLists, type ListInfo, type Problem } from './server';

export function Configure({ widgetInfo, renderWidget, setResult }: WidgetConfigurationScreenProps) {
  const dark = useColorScheme() === 'dark';
  const c = dark
    ? { page: '#1b1b1b', card: '#1e1f20', text: '#e3e3e3', muted: '#c4c7c5', accent: '#bea8fa', tint: '#2b185f' }
    : { page: '#f8fafd', card: '#ffffff', text: '#1f1f1f', muted: '#444746', accent: '#6d4bd8', tint: '#d2c2ff' };
  const [lists, setLists] = useState<ListInfo[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    chosenList(widgetInfo.widgetId).then(setChosen);
    widgetLists().then(setLists, (error) => setProblem(error instanceof Trouble ? error.problem : 'offline'));
  }, []);

  async function choose(list: string | null) {
    await chooseList(widgetInfo.widgetId, list);
    renderWidget(await look(widgetInfo.widgetId));
    setResult('ok');
  }

  return (
    <View style={[styles.page, { backgroundColor: c.page }]}>
      <Text style={[styles.title, { color: c.text }]}>Choose a list</Text>
      {problem ? (
        <>
          <Text style={[styles.note, { color: c.muted }]}>
            {problem === 'login' ? 'Open Tab & Tick and log in first. Until then, the widget asks you to.' : 'Tab & Tick can’t be reached just now. The widget shows your first list until you choose another.'}
          </Text>
          <Pressable onPress={() => choose(null)} style={[styles.button, { backgroundColor: c.accent }]}>
            <Text style={[styles.buttonText, { color: c.page }]}>OK</Text>
          </Pressable>
        </>
      ) : !lists ? (
        <Text style={[styles.note, { color: c.muted }]}>Loading your lists…</Text>
      ) : (
        <FlatList
          data={lists}
          keyExtractor={(list) => list.id}
          renderItem={({ item }) => (
            <Pressable onPress={() => choose(item.id)} style={[styles.list, { backgroundColor: item.id === chosen ? c.tint : c.card }]} accessibilityRole="button">
              <Text style={[styles.listText, { color: c.text }]} numberOfLines={1}>{item.title}</Text>
            </Pressable>
          )}
        />
      )}
      <Pressable onPress={() => setResult('cancel')} style={styles.cancel} accessibilityRole="button">
        <Text style={[styles.buttonText, { color: c.accent }]}>Cancel</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: 24, paddingTop: 48 },
  title: { fontSize: 22, fontWeight: '600', marginBottom: 16 },
  note: { fontSize: 16, lineHeight: 22, marginBottom: 20 },
  list: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, marginBottom: 8 },
  listText: { fontSize: 17 },
  button: { alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 24, borderRadius: 10 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  cancel: { alignSelf: 'flex-end', padding: 12, marginTop: 8 },
});
