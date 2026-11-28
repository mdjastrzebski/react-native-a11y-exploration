import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { experiments, type Experiment } from './src/experiments';

export default function App() {
  const [current, setCurrent] = useState<Experiment | null>(null);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container}>
        <StatusBar style="auto" />
        {current ? (
          <ExperimentScreen experiment={current} onBack={() => setCurrent(null)} />
        ) : (
          <ExperimentList onSelect={setCurrent} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function ExperimentList({ onSelect }: { onSelect: (e: Experiment) => void }) {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title} role="heading">
        RN a11y experiments
      </Text>
      {experiments.length === 0 ? <Text>No experiments yet.</Text> : null}
      {experiments.map((e) => (
        <Pressable
          key={e.id}
          testID={`experiment-${e.id}`}
          role="button"
          style={styles.item}
          onPress={() => onSelect(e)}
        >
          <Text style={styles.itemTitle}>{e.title}</Text>
          <Text style={styles.itemQuestion}>{e.question}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function ExperimentScreen({ experiment, onBack }: { experiment: Experiment; onBack: () => void }) {
  const { Screen } = experiment;
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable testID="back" role="button" accessibilityLabel="Back" onPress={onBack} hitSlop={12}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.headerTitle} role="heading" numberOfLines={1}>
          {experiment.title}
        </Text>
      </View>
      {experiment.fullScreen ? (
        <Screen />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <Screen />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  item: { padding: 12, borderRadius: 8, backgroundColor: '#f1f3f5', gap: 4 },
  itemTitle: { fontSize: 16, fontWeight: '600' },
  itemQuestion: { color: '#555' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#ccc',
  },
  back: { fontSize: 17, color: '#007aff' },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '600' },
});
