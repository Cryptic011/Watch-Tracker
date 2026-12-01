## 2026-11-30 — Reduce bottom-menu page-change delay
- Show the selected page before running its heavier content refresh, so bottom-menu navigation responds immediately.
- Skip rebuilding hidden dashboards in Library-only pages and discard stale renders when users tap through pages quickly.

## 2026-11-30 — Improve poster and episode detail accuracy
- Add TMDb poster backups for films and series when available, matched by media type, exact title, release year and IMDb identity where known.
- Reject ambiguous same-name poster matches instead of selecting whichever provider ranks first, and retain existing artwork when providers are unavailable.
- Fill missing episode descriptions and stills from TMDb only after matching the IMDb-linked series, season, episode number and title; keep verified publisher posters and existing TVMaze details preferred.

## 2026-11-30 — Speed up page navigation
- Make page changes feel quicker and less choppy with a shorter, subtler transition that starts before page rendering.
- Shorten the navigation indicators and include Search in the shared transition, while respecting reduced-motion preferences.

## 2026-11-30 — Add confirmed upcoming episodes early
- Add upcoming episodes to the episode list as soon as verified episode titles, descriptions and release dates are available, without treating them as already released episodes.
- Show the confirmed release date in the top-right of each episode row using DD/MM/YY.
- Resolve dates against the selected UK release platform and avoid duplicates with episodes already released.

## 2026-11-25 — Apply the Paramount+ UK release clock across the catalogue
- Apply the configured 08:00 UK release time to every selected Paramount+ UK series, not only Marshals and Sheriff Country.
- For CBS-sourced episodes, derive the next-day UK platform date from the US Eastern broadcast calendar date; do not reuse the CBS airtime or its UTC date rollover.
- Convert 08:00 through Europe/London so GMT/BST is handled by the episode date, and keep the configured clock distinct from an officially published exact time.
- Keep the regional resolver identical in the browser and reminder worker and add coverage for an unrelated Paramount+ title.

## 2026-11-25 — Canonical official streaming releases
- Added official episode-level release records for Sheriff Country S2E7 and S2E8 using Paramount Press Express episode and release listings.
- Normalized the show-page next episode date, calendar schedule, and recurring schedule from the same official episode record; conflicting provider snapshots can no longer create different dates for the same episode.
- Kept US CBS broadcast timestamps separate from UK Paramount+ next-day streaming timestamps and removed the calendar-only date-priority workaround.
- Added regression coverage for stale Sheriff Country S2E7 dates.
- Kept the UK 08:00 platform clock explicitly separate from official confirmation: Paramount's source confirms next-day availability, but does not publish an exact UK release hour.

## 2026-11-25 — Keep next-episode dates consistent across pages
- Use the same confirmed next-episode date on the show page and calendar when a provider schedule row conflicts with the episode's next-date pointer.
- Add a regression for Sheriff Country S2E7 so the stale 5 December entry cannot override the confirmed 12 December UK streaming date.

## 2026-11-22 — Make Pages deployment retries reliable
- Give each deployment attempt its own artifact and wait for the uploaded file to be visible before publishing.

## 2026-11-22 — Improve Settings access and protect edits to removed titles
- Keep sign-in and Settings usable on small screens and with a keyboard, with a direct Account & Sync shortcut.
- Keep the selected Library sort and preserve recorded episodes when marking a show watched in bulk.
- Show dates without a confirmed release time separately and standardise the import and watched progress labels.
- Keep keyboard focus in the title editor, and show season placeholders when verified season artwork is missing.
- Keep titles deleted across devices and make conflicting offline edits exportable from Account & Sync.

## 2026-11-17 — Protect imported progress and verify release sources
- Keep recorded episode ticks and notes through incomplete schedules, episode corrections, and backup restores.
- Preserve newer library edits when an import fails, and distinguish same-name titles with conflicting catalogue IDs.
- Require matching source information before confirming a selected streaming service’s release time.
- Route background reminder scans to the configured Supabase environment.

## 2026-11-16 — Keep release sources tied to the selected platform
- Preserve the selected service when older broadcast metadata remains on a show.
- Do not reuse a different broadcaster's clock for streaming release status, calendar cards, episode dates or notifications. Keep watched history intact while streaming availability is unconfirmed.

## 2026-11-16 — Preserve the selected release platform
- Default verified UK catalogue entries for Marshals and Sheriff Country to Paramount+ while preserving broadcast choices for existing titles.
- Keep a streaming episode upcoming until platform availability even when the broadcast feed has advanced to next week.

## 2026-11-16 — Paramount+ UK episode availability
- Use Monday 08:00 for Marshals and Saturday 08:00 for Sheriff Country when Paramount+ is the saved platform, using the requested streaming clock.
- Share the release time across calendars, episode dates, availability status and background reminders while preserving source timestamps and watched history.

## 2026-11-11 — Simplify release reminder text
- Show the countdown, airtime, DD/MM date and episode number, removing today and tomorrow wording.

## 2026-11-10 — Countdown first in release reminders
- Start advance reminders with the remaining hours or minutes, followed by the release day, airtime and DD/MM date.

## 2026-11-06 — Episode posters with verified frame fallbacks
- Prefer a genuine publisher-labelled episode poster, then the verified image/frame for that same episode.
- Show matched episode frames immediately while optional publisher artwork loads, and retain them if a poster fails.
- Refresh the poster-only cache and preserve the poster/frame preference offline.
- Keep episode placeholders only when neither source has usable artwork; do not substitute season or show covers.

## 2026-11-06 — Episode posters only
- Require a publisher poster label and exact episode match; an official-host screenshot is not enough.
- Remove TVMaze stills, generic publisher images and screenshot fallbacks from episode rows.
- Discard legacy cached stills and unclassified images, including offline; use an episode placeholder when no poster is verified.
- Preserve series/season covers, episode descriptions, dates and watch controls.

## 2026-11-06 — Complete episode artwork rollout
- Show episode titles, release dates and matching stills immediately while optional publisher artwork loads.
- Ignore delayed image errors from replaced images so they cannot erase current artwork.
- Publish the episode-artwork backend required by the earlier website update.

## 2026-11-05 — Prefer publisher episode artwork
- Prefer episode-specific images published in the verified broadcaster's structured metadata over TVMaze episode stills.
- Match series, season, episode number and episode title; reject shared covers, conflicting images and unsupported image hosts.
- Keep the matching TVMaze image as a broken/missing-artwork fallback, followed by the episode-number placeholder, and retain both sources offline.
- Bound and cache publisher lookups through the authenticated catalogue gateway. Coverage depends on publisher metadata; images are not visually classified.

## 2026-11-05 — Green released-episode bar
- Turn the shared episode release bar green and label it Released once its confirmed airtime has passed.
- Keep future and unconfirmed release dates amber, using the same UTC release instant as the calendar and reminders.
- Update an open show's release bar at airtime and on return to the app without rebuilding season controls or notes.

## 2026-11-05 — Stop late release alerts and retain phone activation
- Expire release alerts after 15 minutes instead of replaying them for 24 hours; use the same expiry in push-service delivery.
- Start new notification registrations with upcoming reminders, without replaying alerts from before registration.
- Preserve the phone connection and delivery history when signing out, pause server delivery, and reconnect on the next sign-in without another activation.
- Prevent foreground repair from reconnecting during sign-out; keep explicit reminder opt-outs in place.
- Add regressions for the Chicago Fire morning catch-up, recurring future alerts, sign-out/sign-in, and notification opt-outs.

## 2026-11-05 — Remove unused native iOS project
- Remove the unused Xcode project, bundled website copies, native adapter, iOS setup guides and native-only tests.
- Remove Capacitor and the iOS bundler dependencies, build commands and obsolete repair script.
- Preserve the website/PWA assets, Web Push, account sync, backend functions, migrations, and web regression checks.
- Keep production reminder coverage independent of the removed native helper and correct the setup documentation.

## 2026-11-05 — Recent shows above Watchlist
- Add a matching poster-card Recents row above Watchlist, showing the latest 15 shows by their added date.

## 2026-11-05 — Release date in reminder brackets
- Replace advance reminder countdowns with the release date in DD/MM brackets, keeping the day and airtime.

## 2026-11-05 — Draggable Shows and Films and recurring weekdays
- Make the Shows and Films selector follow a drag and open the selected page on release, with the same slide motion as the main dock.
- Snap cancelled or short drags back to the selected page and preserve normal taps.
- Keep Calendar as a chronological next-14-days view; organise Recurring Shows from Monday to Sunday with one entry per show's confirmed weekday.
- Prefer the explicit provider schedule over stale recurring snapshots when a release time changes.

## 2026-11-05 — Episode dates and clear reminder timing
- Show each episode's release date beside its name as DD/MM, calculated in GMT.
- Include today, tomorrow or the release date and an accurate countdown in advance push reminders, without a timezone label.
- Use “New episode is available” for release notifications.

## 2026-11-05 — Home recommendations, navigation and reminder continuity
- Base recommendations on saved library interests, with favourites and watched shows weighted more strongly; include matching current shows and exclude saved titles.
- Load Home posters through the verified artwork loader, including legacy poster fields, and retain resolved covers across reopening.
- Preview descriptions in three lines with More and Less controls for the full text.
- Restrict Back gestures to the left edge and preserve horizontal scrolling through shows and Home rows.
- Add the matching sliding selection animation to Shows and Films and animate their content separately from the dock.
- Keep Episode Queue for unstarted shows only, removing any show with watched episode progress.
- Move Recurring shows out of Library to a dedicated calendar-style page, reached from a small badge beside the calendar timezone.
- Remember reminder activation on each device in local storage and IndexedDB, repair missing connections automatically, and preserve explicit device turn-off choices.

## 2026-11-04 — Episode description positioning
- Centre the description box within the screen and keep it clear of device safe areas.
- Separate the episode heading and close button from the scrollable description text.
- Keep the box open when tapping its padding and close it when tapping outside.

## 2026-11-04 — Home, Library, descriptions and account continuity
- Add library-based recommendations, recent episode activity, upcoming releases and recent additions to Home.
- Place a matching Shows and Films dock above the main navigation within Library.
- Open episode descriptions in a dismissible box and keep whole-show descriptions free of premiere promotions.
- Use the title alone in Details and add View all shows & films beneath upcoming seasons.
- Match changelog entries to the repository's actual workflow runs and embed run metadata for offline access.
- Add passkey sign-in and registration for Face ID, Touch ID and device password managers.
- Use one Import and Export area. Import Trakt ZIP, JSON and CSV exports with a preview and merged watch history, and accept existing Watch Tracker exports.
- Sync appearance and sort preferences, preserve concurrent collection edits, and retain verified episode metadata offline, with public provider responses cached for connection failures.
- Add an option to protect offline storage and improve navigation transitions.

## 2026-11-03 — Separate the Shows overview from saved titles
- Open the complete grid from Saved shows in the Shows header. Keep the watchlist, queue and upcoming releases on the Shows overview.

## 2026-11-03 — Keep saved grids on the Shows and Films pages
- Use Library for navigation and recurring shows. Display saved posters and filters only on the dedicated Shows and Films pages.

## 2026-11-03 — Simplify Library navigation
- Open the dedicated Shows and Films pages from one compact row in the Library toolbar.

## 2026-11-03 — Restore Home and dedicate pages to Shows and Films
- Restore Home with search and shortcuts to Library and Calendar.
- Open dedicated Shows and Films pages from poster cards in Library. Keep Recent selected when entering Library or either page.
- Reduce the size of the Shows posters and tighten the spacing between sections.

## 2026-11-03 — Organise Shows and Films inside Library
- Put the Shows watchlist, episode queue, upcoming episodes, upcoming seasons and recurring releases inside Library, alongside a separate Films view.
- Open Library with Recent selected.
- Remove Search controls from Calendar and reduce release card spacing and height.

## 2026-11-03 — Tidy the Shows toolbar
- Remove the extra Settings button and align the status selector with the filter button.

## 2026-11-03 — Separate Shows, Calendar and Library
- Give Calendar a dedicated navigation page and move collapsible Recurring shows into Library.
- Build Shows around poster watchlists, a released-episode queue, episodes in the next seven days and upcoming seasons grouped by year.
- Open Library with Recent selected by default; retain its filter controls and restore explicit filter choices through navigation.
- Keep the shared search button and the tinted navigation animation across Shows, Calendar, Library and Settings.

## 2026-11-03 — Show one calendar card per episode, with its title
- Prefer the current episode schedule over stale recurring entries and next-episode pointers when an airtime changes.
- Show the episode name immediately after its season and episode number in both calendars, retaining names through browser and background refreshes.
- Refresh older schedules with missing episode names without changing watched history or adding delays to airtimes.

## 2026-11-03 — Use source airtimes without added delays
- Remove the four-hour availability delay, regional streaming substitutions and fixed Marshals clock override from calendar cards and reminders.
- Show the actual scheduled airtime in advance notifications; expire advance alerts after 15 minutes instead of replaying them hours late.
- Keep FBI and CIA's separate source timestamps and their 61-minute gap. Preserve existing watch history and sent-delivery records.

## 2026-11-02 — Keep today's releases visible until midnight
- Keep releases in their dated calendar section for the whole day, including after their release time.
- Move them to Prior Releases at the next GMT midnight. Apply the same boundary to Calendar and Recurring shows.

## 2026-11-02 — Restore season covers and show episode titles
- Keep each season's own poster where available; use the matching show's cover for missing or broken season artwork.
- Show the episode number once, with its actual title underneath. Fetch titles alongside episode images, including for older saved shows.

## 2026-11-02 — Restore calendar show posters
- Load hidden poster images immediately once their card enters view, then reveal them after the image loads.
- Keep watching both calendars as you scroll and when other app surfaces render, so later cards also receive their show artwork.
- Verify decoded, visible posters from saved artwork and the matching show provider in Chromium and WebKit.

## 2026-11-02 — Remove calendar filters and clean the whole display
- Remove Today, This week and all calendar range tabs; always show one 14-day dated list.
- Ignore legacy range links so old saved navigation cannot restore the old filtered calendar.
- Remove duplicate headings, totals, footnotes and extra confirmation/exclusion panels from the calendar.
- Keep poster cards, collapsible calendars and a compact current-week Prior Releases section at the bottom.

## 2026-11-02 — Replace the complete calendar display
- Use one shared dated poster-card calendar across Calendar and Recurring shows.
- Replace the repeating Monday–Sunday buckets with actual release dates across the next 14 days.
- Apply confirmed-time filtering, chronological ordering, collapsible sections and this-week-only Prior Releases everywhere.
- Show separate cards for the same series on different dates and keep covers and episode details on each card.

## 2026-11-02 — Collapsible fourteen-day release calendar
- Show the next 14 calendar days by default, grouped by date with cover artwork and episode/time details.
- Preserve the independently collapsible Calendar and Recurring shows sections.
- Move Prior Releases to the bottom and limit it to already-released titles from the current Monday-to-Sunday week, including timed releases earlier today.
- Retain Today and This week filters, exclusions and unconfirmed-streaming sections. Keep date-only releases in a separate confirmation section instead of the dated calendar or Prior Releases.

## 2026-11-02 — Allow touch dragging between navigation pages
- Ignore the original button’s capture-loss event when touch capture transfers to the navigation bar.
- Keep the drag active until release so it can switch Home, Library and Settings in both directions.
- Add real touch-input regression coverage alongside the existing mouse-drag checks.

## 2026-11-02 — Tinted sliding bottom navigation
- Add an explicit sliding selected-page pill to Home, Library and Settings.
- Follow horizontal dragging, snap on release, and continue interrupted tap animations from the visible position.
- Use solid tinted colours without transparency, blur, glass highlights or elastic stretching; retain smooth sliding and a shorter reduced-motion glide.
- Preserve Search, keyboard visibility, navigation history and the current Home/Library layout.

## 2026-10-29 — Fix the nine code-review findings
- Stop fresh sign-ins from reimporting deleted legacy titles; account creation retains the original import flow.
- Save confirmed film release times in GMT, send timed Planned-film reminders, and keep date-only releases explicitly unconfirmed.
- Preserve explicitly confirmed removals through offline saves and revision conflicts without weakening accidental-loss protection or recovery history.
- Claim reminder deliveries atomically with expiring leases, check acknowledgement writes, and reject stale senders.
- Require signed GitHub workflow identity for deployment alerts and keep notification failures separate from successful publication.
- Open the notified title with account checks, and retain explicit reminder preferences when archiving on both web and native iOS.
- Update the Capacitor CLI and its lockfile to remove the reported development dependency advisory.

## 2026-10-27 — Prevent repeat library loss and retain recovery versions
- Reject unexpected sync requests that remove most or all saved titles, including requests from older app versions.
- Block direct bulk deletions and preserve prior versions of changed/deleted titles in private server storage.
- Recover the protected cloud library automatically after a blocked save while retaining independent edits and additions.
- Keep the five most recent nonempty on-device library copies before replacing the local cache.

## 2026-10-27 — Show headings and episode numbers in notifications
- Use only the show/film name as the notification heading, avoiding a repeated app name beside iOS’s attribution.
- Add season/episode numbers to episode release and advance reminders; use “New show out now” for premieres and films.
- Keep platform names and timing notes out of notification text. iOS retains its own web-app attribution.

## 2026-10-27 — Restore missing recurring calendar entries
- Resolve saved series without provider IDs instead of skipping their schedule refresh.
- Include a dated episode or season premiere even when only one future release is announced.
- Keep the full 14-day schedule in the reminder worker and preserve exclusions and saved watch progress.

## 2026-10-27 — Consistent Search navigation and keyboard layout
- Keep the same two-button Library/Settings capsule when Search opens, without adding a temporary third tab.
- Hide the web or native dock while the Search keyboard is open; restore it when the keyboard closes or Search exits.
- Let results use the freed space above the keyboard and preserve Search close, page history and Library scroll restoration.

## 2026-10-26 — Keep release notifications minimal
- Use only the show or film name as the notification title.
- Use “New episode out in …” or “Film out in …” as the body; at release, use “out now”.
- Remove platform names, season numbers and estimated-airtime notes from notification text while retaining the release timing rules.

## 2026-10-26 — Offline reliability and lasting reminder connections
- Open saved libraries immediately when offline and retain queued edits for automatic sync.
- Fall back to the complete installed app on failed or stalled navigation; keep up to 150 viewed public artwork images for offline browsing.
- Preserve valid reminder subscriptions through temporary connection failures, retry checks automatically, and repair missing server registrations without another reconnect tap.
- Keep intentional device turn-off and notification permission controls intact.

## 2026-10-26 — Keep episode and website text out of About
- Reject ITV player descriptions and opaque episode URLs as sources of whole-show metadata.
- Cross-check descriptions against structured episode records and exclude matching episode plots.
- Remove broadcaster watch-site boilerplate and refresh older cached descriptions; retain the existing details fields.

## 2026-10-26 — Prioritise complete platform About descriptions
- Look for whole-title About text on regional streaming platforms before broadcaster and catalogue fallbacks.
- Reject shortened previews and metadata-only text; refresh cached cut-off descriptions.
- Keep release date, released seasons and status alongside the complete synopsis.

## 2026-10-26 — Apply the four-hour watchable-time rule
- Prefer confirmed regional streaming times, retaining Marshals at Monday 08:00 UK on Paramount+.
- Where no streaming time is confirmed, estimate episode availability at broadcast start plus four hours: one hour for the show and three hours to become watchable.
- Apply the rule to existing episode records, calendar cards and reminders without changing saved broadcast dates or watched history. Label estimates explicitly and never add the delay twice.

## 2026-10-26 — Keep unresolved streaming shows visible
- Check every date in the two-week regional streaming window with bounded request concurrency.
- Show unconfirmed streaming releases explicitly in both schedules, separate from undated releases and confirmed release times.
- Compact empty weekdays and retain the streaming-first reminder rules.

## 2026-10-26 — Centre and animate primary navigation
- Centre Library and Settings in a floating capsule with a sliding selection highlight and directional page transitions.
- Keep the separate Library search action clear of the capsule on small screens, with safe-area spacing and light/dark styling.
- Preserve immediate navigation, repeated Library taps, browser history and reduced-motion preferences.

## 2026-10-24 — Use TVMaze for whole-series details
- Load series overviews directly from the matching TVMaze show record across saved titles and search.
- Include the original premiere, genres, language, runtime, status and clearly labelled TVMaze rating; preserve synopsis paragraphs.
- Match by saved TVMaze/IMDb identity, or a unique title/year match, and retain fallback sources when TVMaze is unavailable.
- Invalidate older synopsis caches so the previous broadcaster promotions cannot persist.

## 2026-10-24 — Replace cast-return promos with whole-series overviews
- Reject cast-return announcements even when they contain no season or episode number.
- Read dedicated programme About text before SEO metadata and use the verified distributor's full synopsis when a CBS page only promotes the current run.
- Version and scope verified synopses so older gateway responses cannot return cached season blurbs to the Details panel.
- Keep programme identity checks, source attribution and IMDb fallback; never import Wikipedia text.

## 2026-10-24 — Validate whole-title descriptions across every verified fallback
- Apply whole-series and whole-film synopsis checks to IMDb and Apple TV as well as broadcaster and studio pages.
- Reject season/episode-specific plots, numbered or named episode headings, and trailer promotions without discarding verified ratings and other title-level facts.
- Keep short, genuine whole-film descriptions valid and reject supplied Wikipedia URLs without requesting them.
- Preserve official programme/studio sources first, verified identity matching, and source attribution.

## 2026-10-24 — Prevent duplicate saved titles
- Match a shared TVMaze or IMDb identity even when another provider ID is stale, while keeping distinct remakes and franchise entries separate.
- Open the existing title from search or manual entry instead of saving a second copy.
- Reject duplicate cloud additions and merge concurrent device additions without losing watched episodes, history, notes or lists.
- Keep the original record during cleanup and preserve reminder preferences and available artwork.

## 2026-10-24 — Stabilise iPhone search scrolling
- Dismiss the search keyboard when submitting, swiping vertically through results, opening a title, changing filters or leaving Search.
- Keep the keyboard available while typing and during background result updates; preserve the query and normal result scrolling.
- Suppress elastic overscroll on Search and restore preview focus without moving the page.

## 2026-10-24 — Search the Library first
- Show matching saved titles instantly as you type, ranked by title, with direct access to their existing title pages.
- Search globally automatically when the selected format has no Library match, or on demand with Search all titles.
- Keep Library matches above streamed global results, remove duplicates, and retain local results during network failures.
- Load full descriptions on demand instead of prefetching multiple descriptions for every search.

## 2026-10-24 — Prefer IMDb with verified metadata fallbacks
- Try IMDb title metadata first, then identity-checked TVMaze, Apple TV and JustWatch descriptions when needed.
- Show linked sources and label ratings by provider in film and series details; use the same lookup for search popups.
- Remove Wikipedia and Wikidata lookups, references and browser connections from all metadata paths.
- Reject mismatched remakes and ambiguous matches; retry unsuccessful lookups without caching failures.

## 2026-10-24 — Remove duplicate Library sync prompt
- Remove the extra sync banner between the weekly schedule and Movies/Series.
- Keep the header sync status and detailed Account & Sync information, including pending-save and error states.

## 2026-10-24 — Simplify Library home
- Move Collections beneath the heading inside Movies and Series, with category-specific custom lists.
- Move Continue Watching into Series, respecting the collection, search and watch-status filters.
- Keep Library home free of collection/progress controls and clear hidden collection filters when returning home.

## 2026-10-24 — Remove title-popup scrollbars
- Lock background-page scrolling while a film or series popup is open and restore it automatically on close.
- Hide the popup scrollbar while keeping long episode lists and details accessible on smaller screens.

## 2026-10-24 — Reliable automatic cross-device sync
- Check the account revision every 10 seconds while visible and immediately on focus, return or reconnection; unchanged checks do not download the Library.
- Record accepted granular writes atomically so a lost acknowledgement cannot repeat an edit over a newer device change.
- Retry interrupted uploads automatically with bounded backoff, retain offline edits across reopening, and stop invalid-session retries until sign-in.
- Merge incoming changes with in-flight edits, preserve notes drafts and keep newer episode ticks when saving an older edit form.
- Keep save status pending until device and cloud writes are acknowledged; retry failed device writes before sending cached content.
- Add independent Chromium/WebKit device scenarios for concurrent writes, offline recovery, transient failures, lost acknowledgements and revoked sessions.

## 2026-10-23 — Granular sync, full offline use, recovery and Library upgrades
- Store titles in private account-scoped database rows and save only changed fields, episode deltas, additions and deletions through an atomic revision-checked function.
- Migrate existing Libraries without deleting the legacy compatibility snapshot, and update both account and reminder backends to read canonical title rows.
- Cache a complete versioned app shell before activating an update, allowing offline reopening and durable local edits that sync on reconnection.
- Add optional single-use recovery codes under Account & Sync, verified against the current PIN; recovery rotates the code, resets the PIN and atomically revokes existing sessions.
- Add Continue Watching with the next unwatched released episode, one-tap marking and the existing Undo behaviour.
- Give Library categories, title pages, Search and Settings sections hash URLs with browser Back/Forward and view-state restoration.
- Render episode rows when a season opens instead of constructing every season upfront; preserve expanded seasons and progress-saving behaviour.
- Add Favourites, Archive and custom-list organisation independently of watch status, preserving existing watch history and reminder preferences.
- Preserve the latest colour-only schedule indicators and 24-hour episode grace period.

## 2026-10-23 — Add neon-green status and a 24-hour episode grace period
- Show a neon-green dot when up to date, including newly aired episodes during their first 24 elapsed hours.
- Only count unwatched episodes as behind after the grace period expires; retain amber for one or two older episodes and red for more than two.
- Keep existing overdue episodes counted when a new episode arrives, and leave films and unverified schedules unmarked.
- Update markers at exact release/grace boundaries, including shows without a recurring slot, and keep markers free of visible counts.

## 2026-10-23 — Add colour-only catch-up markers to scheduled shows
- Add a small amber dot for one or two released episodes behind and a red dot for more than two, beside show titles in both schedules and release-history/TBA rows.
- Show no dot when caught up, exclude films and unreleased episodes, and update markers when watch progress changes.
- Use colour-only visible markers with accessible descriptions, without displaying an episode-behind count.
- Reuse marker calculations for repeated show entries within each schedule render.

## 2026-10-23 — Optimise startup, Library, search and episode tracking
- Calculate timeline sorting keys once per title per sort, preserving Current/Recent/release order and fresh release decisions.
- Skip hidden Library sorting and rendering on Settings and Search, calculate watch statistics only on Settings, and reuse progress maps within statistics.
- Preserve unchanged Library and search-result DOM, update enriched descriptions in place, show saved posters during refresh, and briefly cache missing poster results.
- Apply whole-season progress once per action while retaining individual history events, rollback data, other-season progress, and the existing save queues.
- Load changelog entries and GitHub workflow history on demand, coalesce concurrent requests, and preserve the expanded release during status refreshes.
- Reuse calendar formatters and grouping indexes, and wake recurring schedules at airing, 24-hour rollover, or local midnight instead of every minute.
- Remove the document-wide legacy-navigation observer and request the gallery stylesheet with the initial page styles.
- Correct saved-title search navigation and timestamp bulk edits for sync.
- Add operation-count regressions and mobile-browser coverage for startup work, unchanged DOM, and changelog refreshes.

## 2026-10-23 — Show page titles without the repeated app heading
- Keep the app heading on Library home only. Settings, Search, Movies, and Series use their own page headings.
- Preserve the page heading while opening Settings categories and restore the app heading on return home.

## 2026-10-23 — Keep Settings focused on settings
- Hide the Library search box and Planned, Watching, and Watched tracking totals on Settings and all its category panels.
- Restore both controls when returning to Library, and keep the separate Search page's existing layout.

## 2026-10-23 — Add Watch next and simplify Library home
- Add Watch next to the Episodes page, using the earliest unwatched released episode without requiring a season to be opened.
- Save through the existing watch-progress flow, prevent duplicate clicks while saving, and preserve expanded seasons and scroll position.
- Show All released episodes watched when caught up, without offering unreleased episodes or episode actions on films.
- Keep recurring shows first and Movies/Series beneath them, with Your schedule below as a collapsed, keyboard-accessible dropdown.
- Preserve both schedules' expanded state during updates and navigation; cover progress and compact home behaviour in both browsers.

## 2026-10-23 — Open the new title page from every viewing shortcut
- Route upcoming releases, Prior Releases, TBA entries, recurring weekly shows, and saved-title search shortcuts to the same new title page as Library cards.
- Open series on Episodes with Details beside it, and films on Overview; keep Edit as a separate explicit action.
- Return focus to the clicked schedule or Library link when closing details, without jumping the page.
- Verify recurring and upcoming show links, saved search results, and keyboard focus in both browsers.

## 2026-10-23 — Move recurring shows into a Library-home dropdown
- Put Recurring weekly shows at the top of Library home, collapsed by default with an accessible expand/collapse control.
- Hide the dropdown inside Series and Movies lists, preserving its expanded state when returning home and during schedule updates.
- Retain the full Monday–Sunday schedule, saved membership, and 24-hour episode rollover.

## 2026-10-23 — Add a permanent Monday–Sunday recurring schedule
- Add Recurring weekly shows as its own section, independent of Library search, status filters, sorting, and calendar ranges.
- Always show Monday through Sunday in device-local time, retaining each recurring show between episodes.
- Keep aired episodes for exactly 24 elapsed hours, then select the next confirmed episode; retain a Next episode TBA row when no date is announced.
- Preserve verified weekly patterns through metadata refreshes, edits, saves, and reloads, while respecting explicit Weekly Releases exclusions.
- Refresh the schedule at the rollover boundary and when returning to the app; cover rollover, batches, missing dates, mobile layouts, and filter independence.

## 2026-10-23 — Match Settings panels to the Changelog colour
- Use the same theme-aware card colour for Settings categories, Track Sync, and category detail panels as Changelog.
- Remove lighter hard-coded grey surfaces and make detail separators follow the theme, retaining coloured category icons.
- Verify matching panel backgrounds in dark and light modes in both browsers.

## 2026-10-22 — Mark earlier episodes watched within the selected season
- Marking any released episode watched also marks earlier released episodes in that season, for every series and anime season.
- Leave other seasons and later episodes unchanged, preserve existing watched progress, and keep unreleased episodes excluded.
- Keep unmarking individual; Undo restores the exact previous season selection, including any gaps, without overwriting newer changes in that season.
- Cover different season and episode numbers, missing release numbers, persistence, and Undo in automated and browser tests.

## 2026-10-22 — Keep title management beside the total tracked count
- Replace the floating title-management toolbar with one stationary pencil beside the total Series or Movies count, not individual release-list counts.
- Keep the total and management list scoped to all tracked titles in that category, even when a search or status filter hides some titles.
- Preserve existing bulk actions and show selection feedback inside their dialog without overlapping Add show or film.
- Verify placement, category scoping, filtering, and narrow-screen spacing in Chromium and WebKit.

## 2026-10-22 — Make Notes visible and add Episodes/Details navigation
- Open the Notes editor in view from the three-dot menu, preserve drafts on save failure, and timestamp saved notes for reliable sync.
- Show a saved Notes card below the poster only when notes exist; hide it when cleared.
- Move watch status to the bottom of the main view using “Watched to -” and “Watched on:” labels.
- Open series on Episodes and films on Overview, with Details to the right and verified descriptions and available metadata from the matching catalogue record.
- Add browser coverage for Notes save/cancel/clear, persistence after reopening, summary placement, film descriptions, and series metadata.

## 2026-10-22 — Refine season layouts and consolidate today's UI changes
- Replaced conflicting gallery styles with one responsive layout, natural episode thumbnails, readable text, and a clear right-hand scroll gutter.
- Limited progress changes to dedicated 44px watch buttons, preserving expanded seasons, focus, and scroll position after saves.
- Added posters from the matching TVMaze season records, preserving them through edits and metadata refreshes, with neutral placeholders when unavailable.
- Consolidated season and episode artwork loading, removed unused Settings and duplicate detail styles, and kept the title actions in the three-dot menu.
- Rewrote the current release summary around the final implemented features while retaining historical workflow details in this changelog.

## 2026-10-22 — Verify episode artwork and preserve it during saves
- Load the image attached to each matching TVMaze episode when opening a show, including existing saved shows.
- Exclude the series poster and use a neutral placeholder when an episode image is unavailable or fails to load.
- Preserve verified episode images through title saves and metadata refreshes.

## 2026-10-22 — Official episode-specific artwork
- Load episode stills from the matching TVMaze show's episode metadata, validating the show identity when an IMDb or TVMaze ID is available.
- Never substitute the series poster for an episode image; missing official stills retain the episode-number placeholder.
- Fetch artwork asynchronously without rebuilding the episode tracker, preserving expanded seasons and watched controls.

## 2026-10-22 — Restore episode and season marking
- Fixed the expanded episode-row markup so episode names, dates, and watch controls render outside the artwork thumbnail.
- Made the season watch indicator an accessible button that marks every released episode in that season watched or unwatched in one save.

## 2026-10-22 — Move Reminders into Release Reminders and compact season details
- Moved the private reminder history into the Release Reminders settings page and renamed its entry to Reminders.
- Reduced expanded season artwork, row heights, episode thumbnails, and episode typography to match the supplied reference.

## 2026-10-22 — Apply the new Watch Logger app icon
- Replaced the PWA icon with the supplied artwork and added a dedicated 180px iOS home-screen icon.
- Updated icon URLs and kept the non-maskable artwork from being cropped by adaptive masks.

## 2026-10-22 — Isolate owner maintenance controls
- Moved Maintenance into its own Settings drill-in, visible only to authorized owners.
- Styled its controls against the selected light/dark theme so the panel no longer blends into unrelated Settings pages.

## 2026-10-22 — Refine Settings and Prior Releases visuals
- Added distinct iOS-style color treatments for General, Release Reminders, Account & Sync, and Track Sync icons.
- Reserved a narrower but readable metadata column for Prior Releases and adjusted it for small phones.

## 2026-10-22 — Use Bash explicitly for pipeline checks and match sync status
- Fixed run #308's workflow-shell error: the Playwright container defaults to `sh`, but failure-reporting scripts use Bash's `PIPESTATUS`.
- Explicitly selected Bash for both test steps and corrected the Track Sync completion assertion to match the rendered status text.

## 2026-10-22 — Trust the checked-out repo in the Playwright container
- Fixed run #307's exact startup failure: Git rejected repository metadata as dubious ownership inside the container before tests started.
- Both workflows now mark only `$GITHUB_WORKSPACE` as safe before reading Git history for version metadata.

## 2026-10-22 — Refine Settings and release display; remove slow CI setup
- Replaced placeholder Settings glyphs with compact inline icons and retained the requested grouped menu and category drill-ins.
- Fixed Prior Releases metadata collapsing into a narrow column by styling the actual `.release-tba-item` markup.
- Run browser checks in the Playwright 1.62.1 Noble image with preinstalled browser dependencies, avoiding the slow apt downloads that cancelled runs #302; cap each workflow at 10 minutes.
- Wait for Track Sync to finish before continuing browser smoke coverage.

## 2026-10-22 — Wait for Track Sync to finish in browser checks
- Run #305 confirmed the Settings navigation tests pass but exposed a race between the Track Sync request and the following refresh scenario.
- The smoke test now waits for the real sync action to finish before continuing.

## 2026-10-22 — Scope Settings browser assertions to active panels
- Corrected the Account & Sync browser assertion to target its panel rather than matching hidden `.profile-card` elements in other categories.
- Made the Track Sync check wait for the intercepted cloud request before asserting it completed.

## 2026-10-22 — Fix Settings browser smoke test and verify Track Sync
- Scoped Settings back-button checks to the active category after run #303 exposed Playwright's strict-mode ambiguity across the three hidden panels.
- Added browser coverage proving the Track Sync shortcut requests the cloud library rather than only displaying the Settings menu.
- Preserved the separate browser-engine checks and deployment gate.

## 2026-10-22 — Allow slow Playwright dependency setup to complete
- Increased both Actions job limits from 10 to 30 minutes after runs #302 attempts 1 and 2 timed out while Ubuntu's package mirror downloaded Playwright's 142 MB dependency set.
- The cancellation happened during browser setup before application tests or deployment; no source-test failure was reported for those attempts.
- Kept Chromium and WebKit checks enabled and gated deployment on their results.

## 2026-10-22 — Repair Settings navigation and reminder activity regression
- Restored Reminder activity and its View activity dialog inside Settings so existing event handlers do not target missing DOM elements.
- Preserved required release-note history for the actual workflow run number/attempt and library export plus merge-based restore.
- Updated mobile browser smoke tests to navigate General, Release Reminders, and Account & Sync individually and verify their actual controls.
- Kept the iOS-style Settings landing page and Track Sync shortcut.

## 2026-10-22 — Use Settings as the screen title
- Renamed the Preferences heading and navigation accessibility label to Settings, including each category's back-to-Settings action.

## 2026-10-22 — iOS-style Preferences menu and settings drill-in
- Replaced the flat settings screen with a rounded, grouped Preferences menu inspired by the supplied reference, adapted to Watch Logger's implemented features.
- Added General, Release Reminders, and Account & Sync category rows that open their real settings panels, with a back-to-Preferences action.
- Added a Track Sync shortcut wired to the existing Sync Now handler. Unimplemented promotional and placeholder entries are omitted.
- Bumped the app stylesheet cache key; existing setting IDs and handlers are preserved.

## 2026-10-22 — Fix prior releases and refine Preferences
- Removed the Enhance Your Experience promotional panel from Settings as requested.
- Refined Preferences to match the supplied iOS reference more closely: large bold heading, rounded grouped charcoal cards, normal-case section titles, and subtle separators while preserving Watch Logger's real controls.
- Added mobile layout safeguards for prior-release rows so title and episode/date metadata keep usable widths instead of wrapping every few characters.
- Bumped the app stylesheet cache version.

## 2026-10-22 — Retry combined pending Watch Logger updates
- Requeued the latest Preferences redesign together with the existing PNG app icon and title-detail layout/action changes after runs #296 and #297 did not deploy.
- Fixed release-note regression coverage by restoring the required actual run number/attempt and library export/merge-based restore descriptions.
- This commit changes release metadata only; it does not bypass any tests.

## 2026-10-22 — Screenshot-inspired Watch Logger Preferences
- Restyled the existing Settings screen with a bold Preferences heading, a restrained gradient overview card, rounded grouped panels, and subtle row dividers inspired by the reference screenshot.
- Adapted the layout to Watch Logger's real operations only: appearance, background release reminders, account/cloud sync, PIN changes, and sign-out. No fake App Icon, review, support, or other placeholder destinations added.
- Preserved existing control IDs and handlers, and bumped the app stylesheet cache version.

## 2026-10-22 — Repair title detail layout and three-dot menu
- Corrected the mobile detail header and poster sizing, and restored readable season-card proportions.
- Positioned the existing Edit, Notes, and Delete actions as a fixed menu near the three-dot button so it stays visible above the long episode list.
- Kept notes and deletion wired to the existing persistence/rollback handlers, and bumped the gallery stylesheet cache key.

## 2026-10-22 — Double-tap zoom and deployment-check repair
- Bumped the app stylesheet cache key so the global `touch-action: manipulation` rule disabling double-tap zoom is fetched instead of reused from cache.
- Kept pinch-to-zoom and normal panning available; no viewport scaling restrictions added.
- Updated current release notes to satisfy the regression checks for actual workflow run number/attempt and library export/merge-based restore coverage.

## 2026-10-22 — Repair settings layout test entity handling
- Fixed the regression test to compare decoded HTML text, so the valid `Account &amp; Sync` markup is correctly recognised as the visible “Account & Sync” label.
- Kept the consolidated Settings sections and account controls unchanged.

## 2026-10-22 — PNG app icon compatibility
- Added a real PNG app icon for iOS Home Screen, browser favicon, and installed-app manifest support.
- Updated the Apple touch icon and favicon references with a cache-busting version so devices can pick up the PNG.
- Kept the existing Watch Logger icon artwork and updated the web app manifest to use PNG.

## 2026-10-22
- Disable double-tap-to-zoom across the app using `touch-action: manipulation`, while retaining pinch-to-zoom and normal panning. No viewport scaling restrictions added.

## 2026-10-22 — Settings layout regression repair
- Updated the Settings layout regression test to assert the consolidated General, Release Reminders, and Account & Sync sections rather than the superseded multi-section Preferences layout.
- Kept the test coverage for maintenance and changelog placement and verified the account controls remain inside Settings.

## 2026-10-22 — Consolidated Settings and episode tracker fixes
- Replaced duplicate Preferences shortcuts and separate controls with one Settings page containing only working General, Release Reminders, and Account & Sync sections.
- Removed placeholder entries for App Icon, Your Services, backups, reviews, support and feedback that do not have working destinations in this build.
- Fixed the title three-dot menu interaction and kept expanded seasons open after episode progress saves.
- Use episode-specific artwork when available and episode-specific placeholders rather than reusing the series poster when unavailable.
- Bumped gallery assets to version 28.

## 2026-10-22 — Episode tracker and title actions repair
- Fix the three-dot title actions menu so its Edit, Notes, and Delete options can be shown and hidden reliably.
- Preserve expanded season rows after marking an episode watched or unwatched instead of collapsing the season list.
- Render episode-specific artwork when an episode image is available in saved catalogue metadata, falling back to series artwork only when episode artwork is unavailable.
- Bump gallery asset versions so mobile browsers request the updated tracker.

## 2026-10-22

### Grouped Preferences screen
- Add screenshot-inspired Preferences groups for General, Release Reminders, Your Services, App Icon, account/sync, import/export, backups, review, support, feedback and About.
- Existing account, appearance and background reminder controls remain in the page; shortcut rows navigate to the relevant live controls where available.
- Clearly indicate categories whose underlying feature or destination is not yet configured rather than implying those actions are live.

## 2026-10-22

### Season rows and title action menu
- Replace the episode-tracker shortcut with expandable season rows and circular watched toggles for each released episode.
- Add a three-dot title menu for editing, notes, and confirmed deletion; notes and deletion use existing persistence with rollback if saving fails.
- Refresh gallery cache versions so the redesigned tracker loads on mobile clients.

## 2026-10-22

### Redesign title details and season/episode tracking
- Expandable season rows reveal individual released episodes with episode artwork, titles, release dates, and circular watched toggles.
- Season rows display poster artwork and a completion indicator; episode toggles use the existing save-and-undo progress flow.
- The title detail header now has a three-dot menu for Edit show or film, Notes, and Delete show or film.
- Notes save through the existing library persistence flow with rollback if saving fails; deletion is confirmed and restores the prior library state if persistence fails.
- Update gallery and library asset versions so clients request the redesigned UI.

## 2026-10-22

### Fix mobile Upcoming Releases layout and add app icon
- Keep release title, episode/date, and platform metadata within a responsive card grid instead of allowing the metadata column to collapse on narrow iPhone screens.
- Add a compact breakpoint for very narrow phones and bump the dashboard stylesheet cache version.
- Replace the placeholder play-triangle icon with a custom Watch Logger mark and register it for PWA installation.

## 2026-10-22

### Upcoming range, Prior Releases, and Chicago Fire season correction
- Upcoming shows the inclusive rolling window from today through seven days later—October 22–29 for this release.
- This week shows today through Sunday only; earlier releases from Monday through yesterday are grouped under Prior Releases.
- Show only the selected date window, while keeping Dates to be announced and Excluded from Weekly Releases available.
- Keep Chicago Fire's currently airing episodes in Season 15 and suppress the inaccurate Season 16 TBA label while Season 15 continues airing.
- Push-status notifications are still unavailable: Actions continues to log HTTP 401 because production has the older `watchlog-reminders` function. The secure replacement is waiting for approval to redeploy with its existing `verify_jwt: false` setting. No push delivery is claimed.

## 2026-10-22

### Watch statistics and reliability follow-up
- Add a compact Library dashboard summary for total library items, films marked watched, logged episodes, and shows with unwatched released episodes.
- Calculate statistics from saved episode progress and verified released-episode data without changing or rewriting library records.
- Keep the weekly calendar and statistics hidden under the existing Library-only dashboard visibility rules.
- Add regression coverage for statistics accuracy and record immutability; bump dashboard asset cache versions so the updated summary is loaded after deployment.

## 2026-10-16

### Link Weekly Releases opt-out to background reminders and remove notification-run overhead
- Excluding a show from Weekly Releases now removes its episode, season and planned-release events from background reminder scans; the show and its episode progress remain in the Library.
- Re-including the show restores reminder eligibility without needing a separate reminder toggle.
- Send the private owner-only run-status push from the deployment workflow's own `always()` step, instead of launching a separate notification workflow run for every completed attempt.
- Verify the current run ID, workflow ID, run number and commit SHA through GitHub's API using the workflow-scoped Actions-read token; notify with the actual overall run count, short SHA and outcome.
- Notification delivery uses `continue-on-error` so a push-delivery issue cannot overwrite the build/deployment result. Queued runs and runs cancelled before a runner reaches the final step cannot be reported by an in-run step.

## 2026-10-16

### Link Weekly Releases opt-out to background reminders
- Excluding a show from Weekly Releases now removes its episode, season and planned-release events from the background reminder scan as well.
- The show remains in the Library and keeps its episode progress and schedule. Re-including it restores reminder eligibility without a separate reminder setting.
- Add regression coverage for disabling reminders for an excluded show and restoring eligibility when re-enabled; bump reminder/editor asset versions so clients load the updated behaviour.
- Ensure the regression test strips TypeScript parameter annotations from extracted backend helpers before evaluating them in Node's test VM.

## 2026-10-10

### Fix browser refresh test race blocking deployment
- Correct the mobile browser smoke test to wait for the saved PIN session to restore after refresh instead of racing the temporary login screen and attempting to fill a form that has already been hidden.
- Preserve the cloud-persistence assertion and failed-save guard; deployment must pass Chromium and WebKit checks before it can publish.

## 2026-10-10

### Repair navigation deployment and stale-client protection
- Fix the Changelog regression test to load the actual app-core source directly, so its workflow-run-number assertions test the implementation rather than depending on HTML script inlining.
- Keep the bottom navigation restricted to Library, Search and Settings; add a defensive CSS rule that hides retired History and Watchlist tabs if legacy markup is restored.
- Bump app, dashboard, and gallery asset versions and the navigation service-worker cache namespace so deployed clients stop reusing the stale navigation shell.

## 2026-10-10

### Browser regression reliability
- Fix the WebKit refresh smoke test to re-authenticate only when the login email field is actually visible after navigation, avoiding a false failure when the app restores the session.
- Keep the refresh persistence assertion and failed-save protection checks in place.

## 2026-10-10

### Stop new pushes cancelling in-progress deployment checks
- Disable cancel-in-progress for the shared GitHub Pages deployment group. Every push now keeps its own workflow run instead of cancelling the preceding run when another fix is pushed; queued commits are processed in order.

## 2026-10-10

### Notify owner after every completed test and deployment workflow
- Extend the workflow-run notification trigger to include the separate Browser regression checks workflow as well as the deployment workflow, so test-only runs also generate an owner notification on completion.

## 2026-10-10

### Fix Library visibility smoke-test strict-mode failure
- Apply the same first-match handling in the Library visibility assertions as in Settings. The generic `.profile-card` selector matches several distinct Settings cards, so a strict-mode locator check was failing before it could validate the Library transition.
- Keep the visibility check against the real Settings and Library tabs; this is a test correction, not a change to app visibility behavior.

## 2026-10-10

### Deduplicate workflow status push notifications
- Use the existing per-subscription delivery ledger to prevent replayed workflow events from repeatedly notifying devices after successful delivery.
- Keep workflow-status records out of Reminder Activity and preserve retry backoff and failure tracking.
- Treat verified replays with no outstanding delivery as already processed rather than falsely reporting a new delivery.

## 2026-10-10

### Harden reminder scan concurrency and workflow run numbering
- Claim the one-minute reminder scan with a single conditional database update so concurrent cron invocations cannot both pass the stale-scan check.
- Derive the displayed all-workflows run count from GitHub inside the Edge Function instead of trusting a caller-supplied count.

## 2026-10-10

### Make deployments reproducible from committed source
- Remove the deployment-time source rewrite step. The viewport zoom, episode-progress preservation, deterministic library merge, and dynamic editor-height fixes are verified directly in committed source and covered by regression tests.
- Add a regression assertion that deployment cannot silently rewrite source before tests and publishing.

## 2026-10-10

### Fix Settings container boundary
- Keep Account & Sync, Reminder Activity, Appearance and Background Reminders inside the Settings view container. A misplaced closing `div` had closed Settings immediately after Account & Sync, leaving later settings content outside the view and breaking page visibility.
- Bump the app stylesheet and core script cache versions so clients fetch the corrected markup and navigation logic.

## 2026-10-10

### Add regression coverage for Settings placement and navigation visibility
- Add tests that enforce Account & Sync stays out of Library, Settings retains the requested section order, and the floating Add button is restricted to Library.

## 2026-10-10

### Put Maintenance before Changelog in Settings
- Keep the four requested Settings sections in the exact order: Account & Sync, Appearance, Background Reminders, Maintenance. Place Changelog after Maintenance rather than before it.
- Confirmed the Settings and Library views are separate sibling containers; the Library view is hidden whenever Settings is selected, and vice versa.

## 2026-10-10

### Fix Settings layout and floating Add button
- Preserve Settings section order: Account & Sync, Appearance, Background Reminders, then Maintenance; keep Changelog after Maintenance.
- Hide the floating Add show or film button immediately when Search or Settings is selected, and bump script cache versions so mobile browsers load the updated UI.

## 2026-10-10

### Keep Account & Sync inside Settings and restore section order
- Move Account & Sync out of the Library page and into Settings.
- Order Settings as Account & Sync, Appearance, Background Reminders, then Maintenance.

## 2026-10-10

### Fix app startup crash after PIN login
- Remove the stale call to the deleted `updateNotificationTestVisibility` function, which threw a `ReferenceError` during account entry and left the login screen stuck.

## 2026-10-10

### Make refresh persistence assertions target the same title
- Capture the edited media ID before Refresh and verify the saved value by ID after reload/login, avoiding brittle assumptions that the first library item remains first after cloud hydration.
- Apply the failed-save guard to that same record so both refresh scenarios test the same item.

## 2026-10-10

### Fix refresh smoke-test hydration wait
- Pass Playwright's timeout in the options argument, not as the page-function argument, and remove the arbitrary delay after verifying the reloaded library.

## 2026-10-10

### Fix refresh browser smoke-test authentication handling
- Keep the Refresh persistence assertion against the mocked cloud library after navigation.
- Re-authenticate through the real PIN form when the isolated browser test origin returns to the login screen, rather than timing out while assuming its session survives a document reload.

## 2026-10-10

### Fix refresh smoke test navigation wait
- Wait for the page's completed reload event after tapping Refresh instead of waiting for a specific mocked cloud login/load response, which was not a reliable signal for browser navigation.
- Retain the persisted-library assertion after reload and the separate failed-cloud-save guard, so Refresh is still tested for data safety rather than merely clicking the button.

## 2026-10-10

### Fix refresh browser smoke-test wait condition
- Wait for the actual mocked cloud login/load response after tapping Refresh instead of a page-local counter that is inaccessible to the browser test context. This addresses the timeout at the refresh step while retaining the saved-data assertions.

## 2026-10-10

### Fix browser refresh smoke test
- Wait for the mocked session reload response after Refresh instead of evaluating the Node-side `loads` variable inside the browser page, which caused the CI smoke test to fail with `ReferenceError: loads is not defined`.

## 2026-10-10

### Fix notification regression test environment
- Provide the GitHub token and repository metadata in the explicit environment used by the workflow-run regression test, matching the sender's required inputs and allowing the Actions run-count lookup to be mocked.

## 2026-10-10

### Fix notification tests after adding overall run-count lookup
- Mock the GitHub Actions total-count API and provide a test token so notification tests exercise the new failed-inclusive overall run counter rather than failing before the status endpoint is called.

## 2026-10-10

### Remove incorrect commit wording from workflow notifications
- Notification bodies now read `Run #N (abcdef0) has passed/has failed/was cancelled/was skipped` using the repository-wide workflow run count, without the misleading word `commit` or redundant “has been pushed”.

## 2026-10-10

### Display the overall failed-inclusive Actions run count in push notifications
- Use GitHub Actions API `total_count` across all workflows for the displayed Run #, including failed runs; preserve the deployment workflow run number separately for source verification.

## 2026-10-10

### Use actual repository-wide workflow-run total
- Fetch GitHub Actions API `total_count` across all workflows at notification time, counting failed and successful runs alike. Keep this separate from the source workflow run number and run ID.

## 2026-10-10

### Correct overall workflow-run count and refresh browser check
- Include the repository-wide Actions run count in deployment status payloads, separately from the source deployment run number and API run ID; the UI can use the all-workflows count that includes failed runs.
- Make the browser refresh test wait for a confirmed subsequent library load instead of relying on a fragile navigation event while verifying saved data survives refresh.

## 2026-10-10

### Fail workflow notification when push delivery is not confirmed
- Require the private status endpoint to report at least one successful device delivery and zero failures; a zero-device or partially failed result now fails the observer workflow instead of showing a misleading green check.
- Log the delivery count and backend reason in the workflow failure for diagnosis.

## 2026-10-10

### Fix stale private-history regression assertion
- Remove the obsolete test-only push table from the private reminder-history query expectations; the test endpoint was intentionally removed, while actual history/library/subscription queries remain scoped to the verified session account.
- Keep the workflow notification wording change and record this deployment-test correction in the changelog.

## 2026-10-10

### Show commit title and concise workflow status in private notifications
- Use the originating commit's title as the notification title, without a generic title when GitHub supplies one.
- Format the body as “Run #N (SHORTSHA) has been pushed and has passed/has failed …”; remove the word “commit” and keep the actual deployment workflow run number.

## 2026-10-10

### Fix workflow-run notification tests and numbering
- Update notification regression tests to use the originating workflow's dedicated source run ID, run number and SHA fields rather than obsolete push-number and secret fields.
- Assert that the backend payload keeps the GitHub run ID separate from the workflow run number and that endpoint errors include the response body.
- Keep the notification text and push data labelled with the actual workflow run number.

## 2026-10-10

### Use workflow run numbers in private status notifications
- Replace the misleading “Push #N” notification label with “Workflow run #N”, using the completed deployment workflow’s `run_number` rather than a push counter or the observer workflow’s own run number.
- Rename the notification data field from `pushNumber` to `workflowRunNumber`; keep the run ID separate for GitHub API verification.
- Keep the notification private to the owner’s enabled subscriptions.

## 2026-10-10

### Fix source workflow run IDs in private status notifications
- Stop assigning source deployment metadata to GitHub-reserved environment variables, which GitHub Actions does not allow workflows to override.
- Pass the completed deployment's run ID, run number and SHA through dedicated WATCHLOG_SOURCE_* variables so verification checks the correct run rather than the notification workflow itself.
- Include the Edge Function response body in failed notification job logs to make any future rejection diagnosable.

## 2026-10-10

### Correct completed-run verification for private status notifications
- Normalize GitHub run-number, SHA and conclusion comparisons and verify the source workflow ID before allowing private push delivery.
- Log the exact mismatched verification fields and return a distinct 403/502 response, so failures identify the rejecting layer instead of appearing as an opaque 401.
- Keep status delivery restricted to the owner's enabled push subscriptions.

## 2026-10-10

### Fix run-status notification HTTP 401
- Configure the reminder Edge Function to use its in-function authentication rather than Supabase JWT gateway verification: deployment-status requests are verified against GitHub Actions, while reminder and session actions retain their own checks.
- Keep the sender’s public publishable key in the `apikey` header; do not treat it as a bearer JWT.
- Bundle the function configuration/source note and this changelog entry in one repository commit.

## 2026-10-10

### Fix private run-status notification authorization
- Send both the Supabase `apikey` and `Authorization: Bearer` headers when calling the reminder Edge Function, so the authenticated endpoint can accept workflow completion notifications.
- Diagnose the failed run from its job log: the notification request returned HTTP 401 before any delivery attempt; this fix addresses that request authentication failure.

## 2026-10-10

### Remove separate deployment-notification secret dependency
- Verify completed run ID, run number, commit SHA and conclusion against GitHub's public Actions API instead of requiring a separately configured shared secret.
- Keep run-status delivery restricted to the owner's enabled push subscriptions; do not restore the removed test option.

## 2026-10-10

### Remove private notification test option
- Remove the private background push-test control and client-side handlers from Settings; normal background reminders remain available.
- Remove test-queue processing and the private test scheduling endpoint from the reminder service, while retaining activity for actual reminders.

## 2026-10-10

### Repair run-status notification and Changelog numbering
- Make the workflow-run test assert the exact source expressions without brittle regular-expression parsing.
- Send out-of-app run-status notifications through the private reminder backend only to the recipient configured in the private function environment; no in-app/public status broadcast is used.
- Require a strong WATCHLOG_DEPLOYMENT_NOTIFY_SECRET on both GitHub Actions and the Supabase Edge Function; include the workflow run number, commit and outcome in the notification.
- Keep the release-note regression contract for showing the workflow run number beside each Changelog commit.
- Correct the notification payload to use `runNumber` consistently and fix numeric validation so legitimate run numbers are accepted.
- Keep the successful-deployment refresh signal separate from the private push-status notification.

## 2026-10-10

### Fix Changelog workflow-run regression test
- Correct the Changelog assertion to match the actual `Number.isInteger(entry.workflowRunNumber)` rendering logic.
- Keep the separate GitHub Actions `run_number` mapping assertion so workflow numbering remains covered.

## 2026-10-10

### Force-refresh bottom navigation fix
- Keep the bottom navigation limited to Library, Search and Settings; remove legacy History and Watchlist tabs even if an old DOM fragment is restored.
- Bump the navigation service-worker cache namespace and app asset query versions so the deployed shell and scripts are fetched fresh after this push instead of continuing to display a stale cached interface.
- Verify the source HTML contains only the three supported bottom tabs and that the navigation cleanup remains active during DOM updates.

## 2026-10-10

### Changelog run numbers, Weekly Releases fix details, and editor cleanup
- Display the GitHub Actions workflow run number beside each corresponding app commit in Changelog, regardless of success, failure, cancellation, queueing or in-progress status.
- Correct the Weekly Releases opt-out regression assertion that caused the previous test-fix build to fail, and record that failure and its correction in the detailed release notes.
- Keep the per-show exclusion setting saved with the series; excluded series remain tracked in the Library and retain episode progress and reminders.
- Replace the crowded uppercase checkbox copy with an aligned, accessible preference row and concise helper text.

## 2026-10-10

### Weekly Releases opt-out — regression test correction
- Keep the per-show “Hide from Weekly Releases” preference in the show editor and saved media record.
- Exclude opted-out shows from both dated releases and Dates to be announced without affecting library tracking or reminders.
- Correct the regression assertion to match the app's existing ID-based selector convention, so the build tests the actual implementation rather than a nonexistent selector.

## 2026-10-10

### Per-show Weekly Releases visibility
- Add a per-show “Hide from Weekly Releases” setting in the show editor.
- Exclude opted-out shows from dated and to-be-announced weekly release lists while retaining their library record, episode tracking, watched progress, status, and reminders.
- Preserve the preference through edits and cloud sync as part of the existing media record.

## 2026-10-09

### Restore complete Changelog and correct app numbering
- Preserve the full repository commit history in the Changelog; overlay workflow outcomes by commit SHA instead of replacing the history with a filtered list of workflow runs.
- Fix the duplicate-filter key so distinct commits are not collapsed when workflow run numbers are unavailable.
- Keep the user's app commit sequence at 270 existing changes, with the next repository commit numbered 271; do not display GitHub Actions push/run numbers.
- Use clear outcome labels (Verified, Failed, Cancelled, In progress, Queued) against the corresponding app commit.

## 2026-10-09

### Changelog numbering and build repair
- Use repository commit-history numbers for the app version and Changelog entries; do not derive app numbering from GitHub Actions run or push numbers.
- Map workflow outcomes to the corresponding repository commit by commit SHA, so successful, failed, and cancelled attempts refer to a meaningful commit.
- Fix the missing closing brace in build metadata generation that stopped deployment before tests and publishing could run.

## 2026-10-09

### App commit number correction
- Derive the displayed app commit number from the deployment workflow run number, preserving the app numbering offset so push run 183 is app commit 267 and push run 184 is app commit 268.
- Do not use the repository-wide Actions workflow-run total as the app commit number.

## 2026-10-09

### App commit numbering
- Show the app commit number in Changelog entries instead of the individual GitHub Actions push-run number.
- Keep failed, cancelled, queued and in-progress attempts in the same app-commit sequence. The weekly releases redesign is app commit 267.

## 2026-10-09

### Weekly releases redesign
- Redesign “This week’s releases” as a compact, date-led weekly schedule with release counts, time chips, clearer title hierarchy and saved-platform labels.
- Group episodes of the same title airing on the same day/time into a single tappable card to avoid long repeated-title lists.
- Improve empty-day states, dates-to-be-announced grouping, mobile spacing and keyboard focus visibility.

# 2026-10-22

### Coordinated Watch Logger improvements
- Run the complete application and browser test suites before deployment, prevent overlapping deploys from cancelling one another, track the actual GitHub run and retry numbers, and include failed-check details plus recovery guidance in owner notifications.
- Add a post-deployment health check. The first deployment's Pages publish and health check succeeded, but the owner-notification step failed with HTTP 401 because the already-deployed notification endpoint required a GitHub verification token. Notification endpoint outages now produce a visible warning instead of falsely failing a successful publish; deploy and health-check failures still fail the workflow. The Actions token is not sent to Supabase.
- Add reminder states, test sends, delivery history, and deduplication; Weekly Releases exclusions now suppress related reminders.
- Add conflict-aware sync, offline/reconnect preservation, clear sync states, and versioned library export/merge restore.
- Improve the weekly calendar with separate weekly and upcoming-release views, Today/This week/Upcoming filters, re-enable controls for excluded shows, consistent episode/date/status details, and explicit local-timezone labeling.
- Improve library search, sorting, bulk actions, and filter preservation when opening and returning from an item.
- Move Watch Statistics to Settings > Account & Sync and add a profile button to open that section. Improve mobile layout and bulk-action access, touch targets, keyboard focus, visible sync/reminder status, and reduced-motion behavior.

# Changelog

## 2026-10-06

### Changelog and push status history
- Rename the app's “What's new” menu and dialog to **Changelog**.
- Show every repository push in the Changelog, including failed, cancelled, timed-out, skipped, queued, and in-progress pushes rather than only successful changes.
- Resolve each push's GitHub Actions result by commit SHA and preserve the actual push number, using status-specific wording such as “Failed push 178”, “Cancelled push 189”, and “Push 190” for a successful push.
- Keep the existing successful deployment refresh notification separate from the push-status history.

## 2026-10-06

### Deployment status notifications
- Add a private in-app notification to your account only whenever a push/change is sent — including successful, failed, cancelled, or otherwise unsuccessful deployment attempts.
- The notification tells you the push/commit and its outcome so a failed or ineffective change is immediately identifiable.
- Keep the existing successful-deployment refresh signal separate from the new status notification.
- Fix the WebKit smoke check so the known mocked Supabase pin CORS diagnostic does not incorrectly fail an otherwise passing browser run.

## 2026-10-06

### Verified fix
- Keep a TV episode in the upcoming/current release timeline for 24 hours after its actual air timestamp even after TVMaze advances `nextEpisodeDate` to the following episode.
- Use the stored `scheduledEpisodeReleases` metadata as the post-air retention source, with regression coverage for both the upcoming card and current timeline.

## 2026-10-03

### Verified fixes
- Connected the existing root `apply_fixes.py` on `main` to the GitHub Pages deployment workflow.
- The fix script now targets the repository's current split source files rather than assuming all code is inside `index.html`.
- Allow pinch-to-zoom by removing the `user-scalable=no` viewport restriction.
- Preserve episode progress when release/episode metadata for the current season is unavailable instead of clamping progress to zero.
- Make `mergeLibraries` timestamp ties deterministic so the first/cloud record wins an equal-timestamp collision.
- Add `90dvh` to the editor modal height so Safari's dynamic toolbar does not clip the modal.
- The script is idempotent and verifies all four fixes on every deployment.

- 2026-10-06: Fixed Changelog push-status rendering so every result keeps exactly one actual push number with the correct status-specific wording: failed/cancelled pushes use `Failed push N` / `Cancelled push N`, while successful pushes use `Push N`.

- Move private status delivery to a dedicated `workflow_run: completed` observer so completed success, failure, and cancellation outcomes are covered even if the deployment job stops before its final step.
- Remove duplicate status delivery from the deployment workflow and fail visibly if the private notification secret is missing.

- Correct Changelog run labels to use the overall All workflows history position, not the individual workflow's run_number. Display only `Run N (short-commit)` before the change title.

## 2026-11-12 — Protect watched progress, PIN changes and library imports
- Retain saved watched episodes and history when a provider returns a shortened schedule, including editor previews and server reminder refreshes.
- Change the PIN and revoke other sessions in one database transaction; a failure leaves the old credential and sessions unchanged.
- Cancel pending imports after sign-out, account switching or session replacement, including error recovery.
- Preserve native backup fields across multiple files and mixed ZIP imports, and distinguish Trakt IDs from TVDB IDs.
- Add regression coverage and a local PostgreSQL test for transaction rollback, passkey revocation and backend-only permissions.
- Bind this release's detailed notes through an explicit commit trailer so the complete fix can ship in one commit.
