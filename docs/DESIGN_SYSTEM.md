# Design system · Obsidian

**Selected by the owner for LifeOS.** The [stylesheet](../app/style.css) implements Obsidian for the planner and access states. The destinations are Today, Inbox, Upcoming, All tasks, Habits, Goals and Journal. Daily review opens inside Today; morning, evening and period reviews open inside Journal.

**Health.** Give Health a labelled shortcut with Goals, Journal and Career; keep the five phone dock destinations intact. Use the Obsidian flat sections and typography: status and refresh first, then today's workout, this week, daily metrics and latest weight. Pair every label with text; do not use fake target bars, progress percentages, gradients, dietary or medical advice. Show zero separately from missing and dates beside dated observations. “Open FitTrack” is an external link derived from the validated server origin. Today shows one compact Health row (scheduled work, recorded state and available steps/sleep) with navigation to Health; keep its loading or failure contained in that row so tasks, habits and goals remain usable. At 320px allow the module shortcuts to wrap as a full-width labelled row with 48px targets rather than crowding the dock or header.

**Career.** Group Career with Goals and Journal in the sidebar or phone header; leave the five dock destinations intact. Use flat application and action rows, stage headings, labelled editor sheets, disclosure controls for history and explicit text for date certainty. Keep offer terms in a captioned keyboard-scrollable table with sticky row labels. Only the next three confirmed actions from today onward appear in Today's Career section. Keep pay and private notes inside Career.

**Goals.** Place the labelled Goals control beside Journal in the phone header and below Habits in the desktop sidebar. Keep capture and the five phone dock destinations reachable. Use a continuous list with unclipped values, an accessible capped progress bar and next action. The vision board groups by life area with a prominent year, optional statement and monochrome cards. Use a native editor, visible lock explanation, keyboard discard confirmation and inline retry. Pair the SVG trend with dated text and units. Today shows up to three next milestones only.

**Journal and reviews.** Use one private workspace with Entries, Timeline, Reviews and Export tabs. Today shows only compact links to open the journal, morning reflection or evening review, never journal text. Entries use flat rows with date, type, optional mood and title only, without body previews. The native editor explains locked date and type after saving, keeps drafts on failure and conflict, and confirms discards. Timeline marks opted-in entries with a vertical rule. Review views pair labelled saved and live evidence regions, explain that saved snapshots stay frozen on editing, offer Refresh evidence and a version selector for prior revisions; Morning omits all metrics. Export defaults to metadata only, explains omissions, queries only when Prepare export is submitted and hides stale results while form options differ. Stack filter and export labels above full-width controls on narrow containers.

**Habits.** Keep a separate grouped checklist after Today’s tasks. Use the same reachable add action on Habits, native editor and date controls. Habit names open history. Show measured values in text and cap only the visual bar. Pair each calendar date with a state symbol, a visible legend and an accessible date, outcome and quantity. Underline today, outline selection and provide an alternative date input. Keep previous values and correction times below the selected day. Use existing theme tokens, focus rings and reduced-motion rules.

**Installed windows.** Keep the same responsive shell, safe areas, keyboard controls and theme switch. Match browser chrome to the selected background. The launcher uses the existing [Brand](../app/identity.tsx) path in white on `#090909`: 192 and 512px PNGs, a separate opaque 512px maskable PNG with the mark inside the central 80% diameter circle, 180px Apple touch icon and 32px PNG favicon. Orientation is unrestricted.

**Installation and recovery.** Keep install/help inside Owner account and on the sign-in screen. Hide it in standalone mode. Never open a prompt automatically. Reuse inline status notices for a waiting update or failure. Show Offline in the sync area, explain stale data in the workspace and repeat the connection warning inside modal editors. The generic offline launch screen uses the default dark palette and a single keyboard-accessible Try again link.

## Direction

**Reminders.** Keep the page inside Owner account, preserving the phone dock and desktop sidebar. Use labelled keyboard switches, native time and number fields, explicit save/discard, quiet-hour boundaries, device actions and plain-text scheduler and delivery states. Keep lock-screen copy generic. Permission prompts require a user gesture.

Aim for a premium, minimal, modern monochrome workspace. Make the next action obvious through alignment, typography and contrast. Use one clear page title, a compact action area and a continuous list where items are comparable. Give each dashboard element a question it answers. Prefer useful content over card grids, decorative gradients, dull colored panels, random emoji and large blank regions. Avoid nested rounded boxes, chopped edges, misaligned controls and generic dashboard templates.

Study interaction principles: Linear's keyboard efficiency, Vercel's hierarchy, Raycast's command discovery, Things 3's quick capture, Nothing OS's restrained geometry and GitHub's information density. Develop original components and assets. Do not copy brand marks, protected visuals or entire interfaces.

| Original concepts | Distinguishing treatment | What to check in review |
| --- | --- | --- |
| Obsidian — premium monochrome | Deep black page, quiet separators, strong white actions and disciplined density | Can the owner distinguish a deadline from supporting text at a glance? |
| Technical — geometric and dot-matrix inspired | Precise grid, tabular figures and limited dot patterns for progress | Do dates stay clear on small screens and without decorative marks? |
| Minimal — spacious typography-focused | Type-led sections and generous but bounded spacing | Can the owner still see the next few actions above the keyboard? |

**Obsidian** uses an angular LifeOS mark, monochrome line icons, flat lists, a high-contrast primary action and text for time-sensitive states. Today puts deadlines first, followed by selected focus, scheduled work, missed plans and completed work. A task can show “Missed plan”, “Overdue” and a focus star together. Priority is text, with added weight for high and urgent. Show completed and open counts together; omit progress when unavailable or empty.

Use the row menu for focus and plan changes. Keep a distinct completion control and a title button for editing and history. Upcoming uses seven dated sections with individual add controls. A separate deadline in the same week can link to the task without repeating its checkbox. Search filters expand inline; show applied values and a reset action.

## Foundations

### Color and themes

| Semantic token | Dark | Light | Use |
| --- | --- | --- | --- |
| Background | `#090909` | `#FFFFFF` | Page canvas |
| Surface | `#151515` | `#F7F7F7` | Raised region, input group or sheet |
| Elevated surface | `#1C1C1C` | `#FFFFFF` | Account popover |
| Primary text | `#FFFFFF` | `#151515` | Headings, content and principal icons |
| Secondary text | `#B0B0B0` | `#555555` | Dates, descriptions and supporting labels |
| Border | `#292929` | `#E5E5E5` | Decorative separation only |
| Control | `#818181` | `#797979` | Input and checkbox outlines |
| Selected | `#292929` | `#E5E5E5` | Current view and overdue flag |
| Primary action | `#FFFFFF` | `#151515` | Main button fill |
| Primary action text | `#090909` | `#FFFFFF` | Label and icon |

Dark is the default. The theme button switches native controls and page colors together. A first-party `lifeos-theme` preference lets the server render the selected theme on reload. If cookies are unavailable the choice lasts for the page. Keep private data out of appearance settings.

Calculated WCAG contrast ratios (dark / light): primary action **19.91 / 18.26**, secondary text on the selected fill **6.71 / 5.92**, and stronger control outlines against the selected fill **3.73 / 3.46**. These are conservative checks for the solid fills. Subtle borders provide decorative separation only. Pair state with text, weight and shapes. Check forced colors and disabled controls separately.

### Typography and layout

Use the system sans-serif stack and tabular numerals. No font download is required. Use relative units and allow text resizing. Reserve monospace for code and identifiers.

| Role | Size / line height in CSS px at default scale | Weight |
| --- | --- | --- |
| Metadata | 12–13 / 18–20 | 400–500 |
| Supporting text and controls | 14 / 21 | 400–600 |
| Tasks and editable inputs | 15 / 21 and 16 / 24 | 400–500 |
| Section title | 18–20 / 22.5–25 | 600 |
| Page title | 28 / 36 mobile, 32 / 40 desktop | 600 |

- **Spacing:** use a 4px base with steps 4, 8, 12, 16, 24, 32 and 48. Group labels and inputs tightly, separate sections more clearly. Align text baselines, list markers and action edges.
- **Grid:** keep a single task flow with 16–32px gutters and up to 840px of list content. Align task titles, metadata and deadlines across comparable rows.
- **Shape and elevation:** square list rows, 6–8px controls, 12px panels or sheets, pills only for compact status. Use spacing, surface or separators first. Reserve shadows and scrims for actual layers such as popovers and dialogs.
- **Icons:** named Lucide React imports, 16/20/24px with consistent stroke. Enlarge the hit area independently. Pair unfamiliar symbols with text.

| Viewport width | Navigation and layout |
| --- | --- |
| Below 540px | Compact header, bottom navigation and add button. Dates wrap below titles. Native modal opens as a bottom sheet. |
| 540–767px | Same navigation; right-aligned deadlines and centered dialog. |
| 768px and above | Sticky collapsible sidebar, inline add action, bounded list and 480px dialog. |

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
| Desktop sidebar and commands | Collapse with keyboard or pointer. Offer global search and a command palette as working commands become available. Expose shortcuts in menus; avoid overriding typing or browser shortcuts. Offer menu equivalents. |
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

See [testing](TESTING.md) for verification scope and [Phase 1](ROADMAP.md) for the implementation boundary.
