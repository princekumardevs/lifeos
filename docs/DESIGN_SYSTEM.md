# Design system · Midnight Iris — Refined Balanced

**Owner-approved direction: Concept C, Balanced.** The [stylesheet](../app/style.css) applies the same palette and controls to the workspace, access, editors and recovery. The desktop sidebar groups Today, Inbox, Upcoming and All tasks under Planner; Habits, Goals, Journal, Health and Career under Personal. Daily review opens inside Today; morning, evening and period reviews open inside Journal.

**Phone navigation:** Today · Tasks · Add task · Habits · More. Tasks opens All tasks with Inbox and Upcoming alongside. More is a native modal with Inbox, Upcoming, Goals, Journal, Health, Career, Refresh and theme. It also exposes installation when available, Reminders and sign-out in configured mode. Keep the header small and show task sync status. On larger screens use the sidebar and Owner account.

**Health.** Lead with connection, freshness and refresh. Place scheduled and recorded activity and weekly counts beside daily metrics and dated weight when space permits. Stack on phones. Emphasize measured values, distinguish zero from missing and state calorie confirmation explicitly. Avoid extrapolated targets and advice. Open FitTrack uses the validated server origin. Today links to Health through a compact summary with independent loading and recovery.

**Career.** Use flat rows with the stage and next confirmed action, labelled editor sheets, history disclosures and explicit date certainty. Keep offer terms in a captioned keyboard-scrollable table with sticky row labels. Only the next three confirmed actions from today onward appear in Today's Career section. Keep pay and private notes inside Career.

**Goals.** Use a continuous list with unclipped values, an accessible capped progress bar and next action. On phones, group search and filters behind an expandable button and show when filters are applied. Group Vision by life area with a prominent year and optional statement. Keep native editors, lock explanations, discard confirmation and inline retry. Pair the SVG trend with dated text and units. Today shows up to three next milestones.

**Journal and reviews.** Use one private workspace with Entries, Timeline, Reviews and Export tabs. Today shows only compact links to open the journal, morning reflection or evening review, never journal text. Entries use flat rows with date, type, optional mood and title only, without body previews. The native editor explains locked date and type after saving, keeps drafts on failure and conflict, and confirms discards. Timeline marks opted-in entries with a vertical rule. Review views pair labelled saved and live evidence regions, explain that saved snapshots stay frozen on editing, offer Refresh evidence and a version selector for prior revisions; Morning omits all metrics. Export defaults to metadata only, explains omissions, queries only when Prepare export is submitted and hides stale results while form options differ. Stack filter and export labels above full-width controls on narrow containers.

**Habits.** Group by routine. Today lists scheduled habits; the full view pairs each habit with a Monday-first week, today emphasized and the inspected date identified. Align seven symbols to the date headings, below each name on narrow screens. Provide a visible legend and accessible date, outcome and quantity. Distinguish completed, unsuccessful, partial, unlogged, excused, rest, upcoming and unavailable. A failed read offers retry. Habit names open history, including date selection, corrections and retirement. Cap only the visual progress bar.

**Installed windows.** Keep the same responsive shell, safe areas, keyboard controls and theme switch. Match browser chrome to the selected background. The launcher uses the existing [Brand](../app/identity.tsx) path in white on `#090909`: 192 and 512px PNGs, a separate opaque 512px maskable PNG with the mark inside the central 80% diameter circle, 180px Apple touch icon and 32px PNG favicon. Orientation is unrestricted.

**Installation and recovery.** Offer install/help through More or Owner account and on sign-in. Hide it in standalone mode. Never open a prompt automatically. Reuse inline status notices for a waiting update or failure. Show Offline in the sync area, explain stale data in the workspace and repeat the connection warning inside modal editors. The generic offline launch screen uses the default dark palette and a single keyboard-accessible Try again link.

## Direction

**Reminders.** Use labelled keyboard switches, native time and number fields, explicit save/discard, quiet-hour boundaries, device actions and plain-text scheduler and delivery states. Keep lock-screen copy generic. Permission prompts require a user gesture.

**Permanent standards.** Every element should help the owner decide or act. Use one clear title, compact actions, aligned flat lists, purposeful whitespace and text alongside semantic color. Avoid generic dashboard grids, nested cards, oversized greetings, motivational filler, random badges, decorative imagery, gradients, glows, glass effects and heavy shadows. Charts and counts require real source data. Omit unimplemented shortcuts, cosmetic controls, excessive motion and copies of proprietary interfaces.

**Today.** Order tasks by existing groups: deadlines, focus, scheduled work, missed plans, then collapsed completed history. Keep plan and deadline near the title; either can be late independently. Show actual counts and omit the ring without a denominator. Keep milestones and Career actions in the main flow. The supporting column contains non-interactive week context, Habits, Health and private Journal links. Stack it below the main flow when space is limited.

Use the row menu for focus and plan changes. Keep a distinct completion control and a title button for editing and history. Upcoming uses seven dated sections with individual add controls. A separate deadline in the same week can link to the task without repeating its checkbox. Search filters expand inline; show applied values and a reset action.

Label focus as a selection count. Omit repeated Inbox and Focus labels within their own groups and show just the plan time when the heading identifies the plan date. Always retain missed plans and separate deadlines. Display dates as **13 Jan 2027**, omitting the year where the context supplies it. Keep native date fields, export values and IST calendar boundaries unchanged.

## Foundations

### Color and themes

| Semantic token | Dark | Light | Use |
| --- | --- | --- | --- |
| Background | `#11131D` | `#F7F6FB` | Page canvas |
| Sidebar | `#171925` | `#F0EEF8` | Navigation |
| Surface | `#1B1E2D` | `#FFFFFF` | Groups and sheets |
| Elevated | `#24273A` | `#FFFFFF` | Popover |
| Primary text | `#F5F3FF` | `#242239` | Headings and content |
| Secondary text | `#AAB0C4` | `#625F77` | Dates and supporting labels |
| Border / hairline | `#33374A` / `#292D3E` | `#E0DDEC` / `#E8E5F1` | Decorative separation |
| Control | `#737B98` | `#7B778F` | Input and checkbox outlines |
| Selected / text | `#302848` / `#E1D8FF` | `#ECE7FF` / `#5033A8` | Active view |
| Accent / text | `#B7A4FF` / `#1B1530` | `#6347CD` / `#FFFFFF` | Primary action |
| Success | `#83D9BA` | `#216B53` | Completion |
| Warning | `#F6C276` | `#875009` | Missed plan or partial |
| Danger | `#FF9DAD` | `#AD314B` | Failure or overdue |
| Information | `#9CC7FF` | `#315DAD` | Informational status |

Dark is the default. The theme button switches native controls and page colors together. A first-party `lifeos-theme` preference lets the server render the selected theme on reload. If cookies are unavailable the choice lasts for the page. Keep private data out of appearance settings.

Check rendered pairs in each theme, including hover and focus. Use secondary text for readable counts. Reserve control outlines for non-text contrast. Pair state with words and shapes, and check forced colors separately.

### Typography and layout

Use system sans-serif and tabular numerals. Use local serif faces only for Journal dates and reading, and Vision headings. No font download is required. Use relative units and allow text resizing. Reserve monospace for code and identifiers.

| Role | Size / line height in CSS px at default scale | Weight |
| --- | --- | --- |
| Metadata | 12–13 / 18–20 | 400–500 |
| Supporting text and controls | 14 / 21 | 400–600 |
| Tasks and editable inputs | 15 / 21 and 16 / 24 | 400–500 |
| Section title | 16–17 / 20–21 | 620 |
| Page title | 26–32 / 33–40 | 630 |

- **Spacing:** use a 4px base with steps 4, 8, 12, 16, 24, 32 and 48. Group labels and inputs tightly, separate sections more clearly. Align text baselines, list markers and action edges.
- **Grid:** use 16–44px gutters, a 1240px maximum page and 880px task lists. Switch Today to two columns at 880px of available content. Align titles, metadata and deadlines across comparable rows.
- **Shape and elevation:** square list rows, 6–8px controls, 12px panels or sheets, pills only for compact status. Use spacing, surface or separators first. Reserve shadows and scrims for actual layers such as popovers and dialogs.
- **Icons:** named Lucide React imports, 16/20/24px with consistent stroke. Enlarge the hit area independently. Pair unfamiliar symbols with text.

| Viewport width | Navigation and layout |
| --- | --- |
| Below 540px | Compact header, bottom navigation and add button. Dates wrap below titles. Native modal opens as a bottom sheet. |
| 540–767px | Same navigation; centered dialog up to 500px. |
| 768–1023px | Labelled rail, inline capture and scrollable navigation. |
| 1024px and above | Collapsible labelled sidebar and bounded page. |

The form reflows to one field per row when space is tight. Its body scrolls independently of actions. Use safe-area insets, dynamic viewport units and `interactive-widget=resizes-content` for supporting Android browsers. Buttons target at least 48px on mobile and 40px with a fine pointer on desktop.

## Interaction specifications

| Element | Required behavior |
| --- | --- |
| Buttons | One visually primary action per region. Use clear verb labels, secondary and quiet variants, and explicit destructive text. Support hover, press, focus, pending and disabled states. Prevent double submission. Never show a control that does nothing. |
| Inputs and forms | Visible persistent labels, units and helpful defaults. Keep capture title-first with extra fields optional. Match keyboard type to content. Validate near the field, link errors programmatically and preserve authorized inputs on retry. |
| Dialogs | Name the dialog, move focus inside, contain tab order, support Escape and restore focus. Keep actions reachable on short screens. Warn before losing meaningful edits. |
| Bottom sheets | Use for short mobile tasks. Provide a visible close control and a non-gesture path. Scroll the body, keep heading and actions usable above keyboard and safe areas, prevent background interaction. |
| Navigation | Keep a predictable order and visible active destination. Use links for navigation and buttons for actions. Preserve location when toggling the sidebar. Avoid empty destinations for future features. |
| Mobile bottom navigation | Limit to frequent working destinations and reachable capture. Label icons and account for the bottom inset. Avoid covering the last row or focused field. |
| Desktop sidebar and commands | Collapse with keyboard or pointer. Keep search scoped to implemented lists. Preserve native typing and browser shortcuts. |
| Lists | Align completion, title, dates and actions. Wrap long titles and links. Label “Missed plan” and “Overdue” independently. Provide undo or explicit reopen for reversible actions. |
| Tables | Use real headers, caption and announced sort state. Align numeric columns. On mobile prioritize columns or use labelled stacked rows. Contain any unavoidable two-dimensional scrolling within the table. |
| Date pickers | Allow direct entry and keyboard selection. Show timezone, separate plan and deadline labels, provide clear and today actions, and keep time optional. Preserve date-only semantics. |
| Calendars | Monday-first week, visible selected date and current day, readable overlap handling. Offer an agenda alternative and a form or keys for every drag action. |
| Charts and heatmaps | Include title, units, period, scale, source and accessible values or table. Distinguish missing, rest and zero with patterns or labels. Make details available on focus and tap. Avoid decorative series. |
| Toasts | Brief nonblocking status, announced once. Keep consequential failures and recovery actions available inline. Avoid time-limited essential actions. |
| Tooltips | Supplemental hints on hover and focus; dismiss with Escape, keep hoverable and persistent while needed. Supply an accessible name and touch alternative. |

### States and feedback

| State | Design contract |
| --- | --- |
| Empty | Confirm a successful read, explain the scope and offer one useful next step. Distinguish filtered results from an empty collection. |
| Loading and skeleton | Announce loading. Reserve final dimensions, use stable skeletons for longer waits and hide decorative shapes from assistive technology. Never flash an empty success. |
| Refreshing or stale | Keep authorized content in place. Show last successful sync, explain uncertainty and offer retry. Avoid shifting the list while the owner acts. |
| Error and conflict | State what failed, what was saved or remains uncertain and how to recover. Keep drafts on recoverable errors. On lost authorization follow [security](SECURITY.md). Explain conflicting versions without overwriting edits. |
| Disabled or pending | Convey why an action is unavailable, preserve legibility and use native semantics. A spinner must have a text equivalent. |
| Focus and selection | Show a high-contrast focus indicator distinct from selection; target a 2px ring with offset. Avoid clipping it or hiding it under sticky elements. |
| Confirmation | Reserve interruption for consequences such as data loss, disclosure or revocation. Name the affected item, consequence and action. Default to a safe choice and include cancel. |

Use short transitions, provisionally 120–200ms, for state or spatial continuity. Prefer opacity and transform. Respect reduced motion, avoid looping decoration and remove movement that slows repeated capture or completion.

## Acceptance and measurement

- **Android:** test 320, 360, 390 and 430 CSS px widths including long unbroken content. Target **48 × 48 CSS px** touch areas. Respect safe areas and dynamic viewport height. Check portrait, landscape, keyboard open, browser back and internal sheet scrolling. Keep primary actions reachable with no unintended horizontal page scroll.
- **Windows:** verify pointer and keyboard navigation, sidebar collapse, reading width, density, search and command discoverability when available. Avoid stretching a short form across a large monitor.
- **WCAG 2.2 AA target:** semantic landmarks and heading order, skip repeated navigation, visible labels, logical focus order, keyboard alternatives, accessible authentication and announced status/error messages. Check normal text at least 4.5:1, large text 3:1 and meaningful non-text components 3:1. Verify 200% text sizing, reflow at 320 CSS px, focus visibility, target spacing, screen reader output and reduced motion. Test real keyboard and TalkBack flows; no conformance claim is implied.
- **Performance targets:** LCP ≤ 2.5 seconds, INP ≤ 200 milliseconds and CLS ≤ 0.1. Measure representative loads, capture, completion and navigation on both device classes. Record device, throttling, dataset and build. Use field percentiles when enough privacy-safe measurements exist; label lab samples separately. A small private audience may provide insufficient field data.

See [testing](TESTING.md#midnight-iris-local-verification) for local evidence and remaining acceptance checks.
