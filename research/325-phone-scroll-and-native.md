# 325 · Does the phone's message list need to be native?

Question (the author, 2026-12-26): can the conversation and the opened task be drawn natively on the phone and iPad?
They feel like a web page and don't keep up with the finger. For D1169.

## What scrolls today

- The iPhone app's lists are web content in a WKWebView. WebKit scrolls an `overflow` list with a real `UIScrollView`
  in the app's own process: the glide, the rubber band and the frame rate are the system's. VERIFIED: the list was
  found and read as a `UIScrollView` in every run below.
- WebKit moves it without asking the page, unless the page has a touch listener that may cancel the touch (one not
  marked passive). Then it waits for the page's answer. VERIFIED by the measurements.

## Measured

iOS 27.2 Simulator (iPhone 17 Pro), XCUITest drags at 500 points a second, the list's `contentOffset` and the finger
read on every display frame. "Busy" is the page blocked 150 ms out of every 200. All VERIFIED.

A bare page of 600 rows, 4 drags each:

| Page | Listener on the document | Drags that scrolled | Time to first move |
|---|---|---|---|
| idle | none | 4 of 4 | 16–32 ms |
| idle | `touchmove`, not passive | 4 of 4 | 16–32 ms |
| busy | none | 4 of 4 | 32 ms |
| busy | `touchmove`, not passive | **2 of 4** | **83 ms**, then 30 pt behind |
| busy | `pointermove`, not passive | 4 of 4 | not read |

Ducter's own page (a task of 90 turns), busy, 5 drags each:

| Build | Time to first move | The list at the end of a 249 pt drag |
|---|---|---|
| 0.1.294 | 82–116 ms | 199–217 pt |
| with D1169 | 16–32 ms | 242–249 pt |

The listener was the page's edge swipe back (`nav.ts`), on the window since that gesture was built; in Safari a second
one came with D1132 (`keyboard.ts`). Both are gone. A listener added late, inside `touchstart`, neither delays a scroll
nor can stop one; `touch-action` in CSS does stop one and delays nothing.

## If it were native

| Way | What it gives | What it costs |
|---|---|---|
| Keep the page (recommended) | the system's own scrolling, one screen for iPhone, iPad, Android and the web | every listener on the page has to stay out of the way (now a test) |
| SwiftUI and Compose lists | native text selection and menus | the message, card, ask, step and code views written twice more (the web's `views.tsx` and `transcript.tsx` are 7,300 lines) and three clients to keep alike |
| MyGo's phone backend | the Mac app's own Go views on the phone | DOCUMENTED since this summer (`docs/mobile`), and in the version `apps/desktop` pins. Its lists are drawn and flung by MyGo, not by UIKit; the Mac views are made for 1000 points and wider. Not tried |

## Implications for Ducter

1. The lag had a cause in the page and is fixed there. Native lists would have hidden it at a high price.
2. MyGo on phones changes research 32's "not today". It is the one native way that would not add a third set of views:
   worth a small trial if a real phone still feels wrong after D1169.

**Not verified:** a real iPhone, an iPad or an Android phone; 120 Hz; a page made busy by real work, not a loop.
