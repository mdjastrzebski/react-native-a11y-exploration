import { StyleSheet, Text, View } from 'react-native';

/**
 * Does `accessible={false}` on <Text> hide it from the screen reader?
 *
 * Each case renders a short label (T1, T2, ...) so the case can be found in
 * accessibility snapshots and screen reader output.
 */
export function TextAccessibleFalse() {
  return (
    <View style={styles.container}>
      <Case title="T1 baseline (no props)">
        <Text>T1 plain text</Text>
      </Case>

      <Case title="T2 accessible={false}">
        <Text accessible={false}>T2 accessible false</Text>
      </Case>

      <Case title="T3 accessible={true} (explicit)">
        <Text accessible>T3 accessible true</Text>
      </Case>

      <Case title="T4 accessible={false} + onPress">
        <Text accessible={false} onPress={() => {}}>
          T4 pressable accessible false
        </Text>
      </Case>

      <Case title="T5 accessible={false} inside an accessible View">
        <View accessible style={styles.group}>
          <Text>T5 sibling text</Text>
          <Text accessible={false}>T5 accessible false in group</Text>
        </View>
      </Case>

      <Case title="T6 nested: accessible={false} on inner Text">
        <Text>
          T6 outer <Text accessible={false}>T6 inner accessible false</Text>
        </Text>
      </Case>

      {/* Reference: props that are documented to hide content. */}
      <Case title="R1 aria-hidden">
        <Text aria-hidden>R1 aria hidden</Text>
      </Case>

      <Case title="R2 importantForAccessibility no-hide-descendants (Android)">
        <Text importantForAccessibility="no-hide-descendants">R2 important no hide</Text>
      </Case>

      <Case title="R3 accessibilityElementsHidden (iOS)">
        <View accessibilityElementsHidden>
          <Text>R3 elements hidden</Text>
        </View>
      </Case>
    </View>
  );
}

function Case({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.case}>
      {/* The caption is a hint for sighted readers only. Hide it so it does not pollute the tree. */}
      <Text style={styles.caption} aria-hidden importantForAccessibility="no-hide-descendants">
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  case: { gap: 4, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ddd' },
  caption: { fontSize: 12, color: '#888', fontFamily: 'Menlo' },
  group: { padding: 8, backgroundColor: '#f1f3f5', borderRadius: 6 },
});
