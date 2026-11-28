import { useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

/**
 * Does the accessibility tree expose elements that are not on screen: content in the
 * off-screen part of a ScrollView, or FlatList rows outside its render window?
 *
 * Only one case is mounted at a time, so each snapshot shows a single scroll container.
 * Rows are plain <Text> labelled `<case> row NNN` so they are easy to find in snapshots.
 */

const ROW_HEIGHT = 100;
const SCROLL_ROWS = 30;
const LIST_ROWS = 500;

const pad = (n: number) => String(n).padStart(3, '0');
const rows = (count: number) => Array.from({ length: count }, (_, i) => pad(i + 1));

type CaseId = 'S1' | 'S2' | 'S3' | 'F1' | 'F2' | 'F3';

const CASES: { id: CaseId; title: string }[] = [
  { id: 'S1', title: `S1 vertical ScrollView, ${SCROLL_ROWS} rows` },
  { id: 'S2', title: 'S2 horizontal paging ScrollView, 6 pages' },
  { id: 'S3', title: 'S3 vertical ScrollView + removeClippedSubviews' },
  { id: 'F1', title: `F1 FlatList, ${LIST_ROWS} rows, default props` },
  { id: 'F2', title: 'F2 FlatList + removeClippedSubviews={false}' },
  { id: 'F3', title: 'F3 FlatList + removeClippedSubviews={true}' },
];

export function OffscreenScrollContent() {
  const [active, setActive] = useState<CaseId>('S1');
  const title = CASES.find((c) => c.id === active)!.title;

  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {CASES.map((c) => (
          <Pressable
            key={c.id}
            testID={`case-${c.id}`}
            role="button"
            aria-selected={c.id === active}
            style={[styles.tab, c.id === active && styles.tabActive]}
            onPress={() => setActive(c.id)}
          >
            <Text style={c.id === active && styles.tabTextActive}>{c.id}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.caption} aria-hidden importantForAccessibility="no-hide-descendants">
        {title}
      </Text>
      <View style={styles.body} key={active}>
        <Case id={active} />
      </View>
    </View>
  );
}

function Case({ id }: { id: CaseId }) {
  switch (id) {
    case 'S1':
      return <VerticalScroll id="S1" />;
    case 'S2':
      return <HorizontalScroll />;
    case 'S3':
      return <VerticalScroll id="S3" removeClippedSubviews />;
    case 'F1':
      return <List id="F1" />;
    case 'F2':
      return <List id="F2" removeClippedSubviews={false} />;
    case 'F3':
      return <List id="F3" removeClippedSubviews />;
  }
}

function VerticalScroll({ id, removeClippedSubviews }: { id: CaseId; removeClippedSubviews?: boolean }) {
  return (
    <ScrollView testID={`${id}-scroll`} removeClippedSubviews={removeClippedSubviews}>
      {rows(SCROLL_ROWS).map((n) => (
        <Row key={n} label={`${id} row ${n}`} />
      ))}
    </ScrollView>
  );
}

function HorizontalScroll() {
  const { width } = useWindowDimensions();
  return (
    <ScrollView testID="S2-scroll" horizontal pagingEnabled>
      {rows(6).map((n) => (
        <View key={n} style={[styles.page, { width }]}>
          <Text style={styles.pageText}>S2 page {n}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

function List({ id, removeClippedSubviews }: { id: CaseId; removeClippedSubviews?: boolean }) {
  return (
    <FlatList
      testID={`${id}-list`}
      data={rows(LIST_ROWS)}
      keyExtractor={(n) => n}
      renderItem={({ item }) => <Row label={`${id} row ${item}`} />}
      getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
      removeClippedSubviews={removeClippedSubviews}
    />
  );
}

function Row({ label }: { label: string }) {
  return (
    <View style={styles.row}>
      <Text>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 },
  tab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: '#f1f3f5' },
  tabActive: { backgroundColor: '#007aff' },
  tabTextActive: { color: '#fff' },
  caption: { fontSize: 12, color: '#888', fontFamily: 'Menlo', paddingHorizontal: 12, paddingBottom: 8 },
  body: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#ccc' },
  row: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#ddd',
  },
  page: { justifyContent: 'center', alignItems: 'center', backgroundColor: '#f8f9fa' },
  pageText: { fontSize: 20 },
});
