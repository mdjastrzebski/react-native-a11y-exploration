# Does the accessibility tree expose off-screen scroll content?

**Answer: yes, if the native view is attached. Two things decide that: whether React mounted the row, and whether `removeClippedSubviews` detached it.**

| Content | iOS (XCTest tree) | Android (UIAutomator tree) |
| --- | --- | --- |
| `ScrollView` children below the fold | **exposed** (not hittable) | **exposed** (`visibleToUser=false`) |
| `ScrollView` + `removeClippedSubviews` | on-screen only | on-screen only |
| `FlatList` rows in the render window, default props | **exposed** | on-screen only (`removeClippedSubviews` defaults to `true` on Android) |
| `FlatList` + `removeClippedSubviews={false}` | exposed | exposed |
| `FlatList` + `removeClippedSubviews={true}` | on-screen only | on-screen only |
| `FlatList` rows outside the render window | absent (not mounted) | absent (not mounted) |

Off-screen content that is missing from the tree is still reachable on Android. When TalkBack swiped past the last visible row, it scrolled the container and focused the next row, which had not been in the tree a moment earlier. This held for both the clipped `FlatList` (F1) and the clipped `ScrollView` (S3).

Setup: Expo SDK 58, React Native 0.88.1 (New Architecture). iOS: `iPhone 17` simulator (iOS 26.5, 402×874 pt). Android: `plaintext_vrt_api36_pixel9` emulator (API 36, 1080×2424 px) with TalkBack. Screen: `experiments/src/experiments/OffscreenScrollContent.tsx`. It mounts one case at a time, full screen. Each row is a 100 dp tall `View` holding a plain `<Text>` labelled `<case> row NNN`. About 7 rows fit on screen.

## Cases

| Case | Code | iOS rows in tree | Android rows in tree |
| --- | --- | --- | --- |
| S1 | `<ScrollView>`, 30 rows | **1–30** (8–30 off-screen) | **1–30** (8–30 `visibleToUser=false`) |
| S2 | `<ScrollView horizontal pagingEnabled>`, 6 screen-wide pages | **1–6** (2–6 off-screen) | **1–6** (2–6 `visibleToUser=false`) |
| S3 | `<ScrollView removeClippedSubviews>`, 30 rows | 1–7 | 1–7 |
| F1 | `<FlatList>`, 500 rows, default props | **1–74** | 1–7 |
| F2 | `<FlatList removeClippedSubviews={false}>` | **1–74** | **1–79** |
| F3 | `<FlatList removeClippedSubviews>` | 1–7 | 1–7 |

F1 on iOS after scrolling to row 150: rows **1–10 and 77–217** were in the tree. That is the render window around the viewport, plus the first `initialNumToRender` (10) rows, which `VirtualizedList` keeps mounted so that scroll-to-top is fast.

## Why

Both platforms build the accessibility tree from the native view hierarchy. Neither one prunes by viewport:

- **iOS:** XCTest returns every accessibility element in the hierarchy, off-screen ones included. They are only marked not hittable. Each off-screen `<Text>` still has its `RCTAccessibilityElement` child, which is the element VoiceOver focuses (see the `text-accessible-false` finding).
- **Android:** `AccessibilityNodeInfo`s are produced for every attached view. Off-screen ones carry `isVisibleToUser() == false`.

So exposure depends only on whether a native view exists and is attached:

1. **Virtualization (`FlatList`)** decides what React mounts. With the defaults (`initialNumToRender` 10, `windowSize` 21) the window spans about 10 viewports on each side, so about 70 rows past the fold are mounted and exposed. Rows outside the window have no native view at all.
2. **`removeClippedSubviews`** detaches mounted views that lie outside the scroll container's bounds. Detached views drop out of the accessibility tree on both platforms. `FlatList` defaults it per platform in `Libraries/Lists/FlatList.js`:

   ```js
   function removeClippedSubviewsOrDefault(removeClippedSubviews: ?boolean) {
     if (ReactNativeFeatureFlags.shouldUseRemoveClippedSubviewsAsDefaultOnIOS()) {
       return removeClippedSubviews ?? true;
     } else {
       return removeClippedSubviews ?? Platform.OS === 'android';
     }
   }
   ```

   That is why F1 matches F2 on iOS and matches F3 on Android. If the `shouldUseRemoveClippedSubviewsAsDefaultOnIOS` flag is turned on, iOS F1 should behave like F3. This experiment ran with the flag off.

## Evidence

### iOS: XCTest tree (`agent-device snapshot --raw --json`)

The regular `agent-device snapshot` hides off-screen nodes and prints `[content below scroll-area hidden]`. Use `--raw` to see the whole tree. Excerpt for S1 (screen height 874 pt):

```text
S1 row 007  y=815   hittable=true   RCTParagraphComponentView + RCTAccessibilityElement
S1 row 008  y=915   hittable=false  RCTParagraphComponentView + RCTAccessibilityElement   ← off-screen
...
S1 row 030  y=3115  hittable=false  RCTParagraphComponentView + RCTAccessibilityElement
S2 page 002 x=547   hittable=false  RCTParagraphComponentView + RCTAccessibilityElement   ← off-screen (right)
S3: only rows 001–007
F1: rows 001–074; row 074 at y=7515
F3: only rows 001–007
```

The scroll bar element reports the full content size even when rows are not mounted. On F1 it reads "Vertical scroll bar, 76 pages", which comes from `getItemLayout` over 500 rows.

VoiceOver itself does not run in the iOS Simulator. The iOS result therefore rests on the XCTest tree and the RN source, not on VoiceOver output. On a device, VoiceOver is expected to move focus into the off-screen elements of S1, S2 and F1, scrolling them into view. Whether it auto-scrolls past the clipped content of S3 and F3 still needs a check on real hardware.

### Android: UIAutomator tree (`agent-device snapshot --raw --json`)

```text
S1 row 007  y=2171  visibleToUser=true
S1 row 008  y=2434  visibleToUser=false   ← off-screen, still in the tree
F1: 7 rows, all visibleToUser=true
F2: 79 rows, 72 with visibleToUser=false
```

### Android: real TalkBack

On F1 and S3, focus was moved with TalkBack swipe-right gestures (`scripts/talkback.sh next`) and read from the green focus outline in screenshots:

```text
Back → title → S1 … F3 → row 001 → … → row 007 → (list scrolls one page) → row 008
```

Row 008 was not in the tree before the swipe. TalkBack scrolled the container forward (`ACTION_SCROLL_FORWARD`), the newly attached rows appeared, and focus landed on row 008. The same happened on S3.

![TalkBack focus on "F1 row 008" after auto-scroll](assets/offscreen-scroll-content-android-talkback-f1-row8.png)

## How agent-device treats off-screen elements

agent-device filters to on-screen elements by default. Off-screen nodes exist in the raw tree, but plain commands do not see them. Tested on S1 with agent-device 0.21.44, where row 005 is on screen and row 020 is below the fold:

| Command | Row 005 (on screen) | Row 020 (off screen), default | Row 020 with `--raw` |
| --- | --- | --- | --- |
| `snapshot` / `snapshot -i` | listed | **not listed** (iOS prints `[content below scroll-area hidden]`) | listed, with real off-screen rect |
| `is exists 'label="S1 row 020"'` | passes | **fails**: `Selector did not match` (iOS and Android) | **passes** (iOS and Android) |
| `is visible ...` | passes | fails: `Selector did not match` | Android: fails with `actual={"visible":false,...}` |
| `press 'label="S1 row 020"'` | taps | fails: `selector_not_found`, nothing dispatched | Android: refused, `offscreen_selector` ("resolved to an off-screen element and is not safe to press"); iOS: `AMBIGUOUS_MATCH` (see below) |
| `find 'S1 row 020'` | taps | fails: `find did not match any element` ("scroll first if the element may be off-screen") | — |

- On Android even row 008, just below the fold, did not match a default selector.
- The Android `offscreen_selector` refusal includes the element rect (`y=5584`), the list viewport (`y=499…2361`) and `scrollDirection: "down"`. Its hint is `scroll down --until 'label="S1 row 020"'`.
- On iOS a raw `press` does not get as far as the off-screen check. The raw tree holds two nodes per `<Text>` (`RCTParagraphComponentView` and its `RCTAccessibilityElement` child), so the selector matches both, and the press stops with `AMBIGUOUS_MATCH`.

The upshot: to agent-device, off-screen controls do not exist until you scroll them on screen. `--raw` reveals them for inspection and `is exists`, but it never taps them. The supported path is `agent-device scroll <direction> --until <selector>` followed by a regular `press`. That is how F1 row 150 was reached above (`Scrolled down 34 passes until label="F1 row 150" was visible`).

## Implications

- The raw platform trees (XCTest, UIAutomator) expose mounted off-screen rows, so tools that read them directly (XCTest queries, UIAutomator, Detox, Maestro) can match elements that are not on screen. Check `hittable` or `visibleToUser` before you treat an element as on screen.
- agent-device hides this by default (see the section above). Use `--raw` to inspect what the platform actually exposes, and `scroll --until` to act on it.
- Do not count on off-screen rows being in the tree. Whether they are depends on platform defaults (`removeClippedSubviews`) and on the `FlatList` window.
- For screen reader users on Android, clipping or virtualization did not block linear navigation in this experiment, because TalkBack scrolls the container when it runs out of visible items.

## Reproduce

```bash
cd experiments && yarn start
agent-device open com.mdjastrzebski.a11yexperiments --platform ios --device "iPhone 17" --relaunch
agent-device press 'id="experiment-offscreen-scroll-content"' --settle
agent-device press 'id="case-F1"' --settle        # case-S1 … case-F3
agent-device snapshot --raw --json
agent-device scroll down --until 'label="F1 row 150"' --max-passes 40
agent-device snapshot --raw --json
# agent-device selector behavior for off-screen rows (on S1)
agent-device is exists 'label="S1 row 020"'          # fails
agent-device is exists 'label="S1 row 020"' --raw    # passes
agent-device press 'label="S1 row 020"' --raw --json # Android: offscreen_selector; iOS: AMBIGUOUS_MATCH
# Android: same steps with --platform android, then
scripts/talkback.sh on   # then: scripts/talkback.sh next ×15, adb exec-out screencap -p
scripts/talkback.sh off
```
