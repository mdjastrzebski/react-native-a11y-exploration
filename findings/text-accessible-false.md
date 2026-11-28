# Does `accessible={false}` hide `<Text>` from the screen reader?

**Answer: on iOS yes, on Android no.**

| Platform | `<Text accessible={false}>` | Evidence |
| --- | --- | --- |
| iOS (VoiceOver) | **Hidden.** VoiceOver has nothing to focus. | XCTest tree + RN source |
| Android (TalkBack) | **Still read.** TalkBack focuses it like any other text. | Real TalkBack swipe walk |

So `accessible={false}` is **not** a cross-platform way to hide text. Use `aria-hidden` instead, which hid the text on both platforms in this experiment.

Setup: Expo SDK 58, React Native 0.88.1 (New Architecture), iPhone 17 simulator on iOS 26.5, `plaintext_vrt_api36_pixel9` emulator on Android API 36 with TalkBack 16.0. Screen: `experiments/src/experiments/TextAccessibleFalse.tsx`.

## Cases

| Case | Code | iOS (VoiceOver) | Android (TalkBack) |
| --- | --- | --- | --- |
| T1 | `<Text>` | focusable | focusable |
| T2 | `<Text accessible={false}>` | **hidden** | **focusable** |
| T3 | `<Text accessible>` | focusable | focusable |
| T4 | `<Text accessible={false} onPress>` | **hidden** | **focusable** |
| T5 | `<View accessible>` containing `<Text>` and `<Text accessible={false}>` | group read with **both** texts | group focused as one item |
| T6 | `<Text>outer <Text accessible={false}>inner</Text></Text>` | inner is read as part of outer | inner is read as part of outer |
| R1 | `<Text aria-hidden>` | hidden | hidden |
| R2 | `<Text importantForAccessibility="no-hide-descendants">` | focusable (prop is Android-only) | hidden |
| R3 | `<View accessibilityElementsHidden><Text>` | hidden | focusable (prop is iOS-only) |

## Why

`Libraries/Text/Text.js` resolves `accessible` differently per platform:

```js
const _accessible = Platform.select({
  ios: accessible !== false,
  android: accessible == null ? onPress != null || onLongPress != null : accessible,
```

- **iOS:** `RCTParagraphComponentView` always returns `isAccessibilityElement = NO`. Its `accessibilityElements` returns `[]` when `accessible` is false, and returns the text's `UIAccessibilityElement`s otherwise. With `accessible={false}` there is nothing for VoiceOver to land on.
- **Android:** a plain `<Text>` is already `accessible=false` by default (unless it has `onPress`). The prop only controls whether the view is *focusable*. TalkBack reads any text-bearing view that is important for accessibility, focusable or not, so `accessible={false}` changes nothing that TalkBack sees.

Hiding containers are a different matter. In T5 and T6, the `accessible={false}` text is still announced, because the containing accessible element or outer `<Text>` builds its label from all its text.

## Evidence

### iOS: XCTest tree (`agent-device snapshot --json`)

Each focusable text has an `RCTAccessibilityElement` child. T2 and T4 have only the bare paragraph view, which VoiceOver does not focus:

```text
T1  RCTParagraphComponentView "T1 plain text"
      RCTAccessibilityElement   "T1 plain text"        ← VoiceOver element
T2  RCTParagraphComponentView "T2 accessible false"   ← no element child
T3  RCTParagraphComponentView "T3 accessible true"
      RCTAccessibilityElement   "T3 accessible true"
T4  RCTParagraphComponentView "T4 pressable accessible false"
T5  RCTViewComponentView      "T5 sibling text, T5 accessible false in group"
T6  RCTParagraphComponentView "T6 outer T6 inner accessible false"
      RCTAccessibilityElement   (same label)
R1, R3: absent from the tree
```

VoiceOver itself does not run in the iOS Simulator. The iOS result therefore rests on this tree and the RN source above, not on VoiceOver output. To confirm on a real device, swipe through the screen with VoiceOver on: T2 and T4 should be skipped.

### Android: real TalkBack

Focus was moved with TalkBack swipe-right gestures (`scripts/talkback.sh next`). Each focused element was read from the green focus outline in a screenshot and matched to the node rects from `agent-device snapshot --json`:

```text
Back → "Text accessible={false}" → T1 → T2 → T3 → T4 → T5 (group) → T6 → R3 → (wraps to Back)
```

TalkBack focused T2 and T4. It skipped R1, R2 and the case captions, which are `aria-hidden`. `agent-device audit` printed the same order as its estimate (modeled on TalkBack 16.2 rules).

![TalkBack focus on "T2 accessible false"](assets/text-accessible-false-android-talkback-t2.png)

The UIAutomator tree (`agent-device snapshot`) lists **every** text on Android, `aria-hidden` ones included. It cannot answer this question on its own.

## Reproduce

```bash
cd experiments && yarn start
agent-device open com.mdjastrzebski.a11yexperiments --platform ios --device "iPhone 17" --relaunch
agent-device press 'id="experiment-text-accessible-false"' --settle
agent-device snapshot --json
# Android
agent-device open com.mdjastrzebski.a11yexperiments --platform android --relaunch
agent-device press 'id="experiment-text-accessible-false"' --settle
agent-device audit
scripts/talkback.sh on   # then: scripts/talkback.sh next, screenshot, repeat
scripts/talkback.sh off
```
