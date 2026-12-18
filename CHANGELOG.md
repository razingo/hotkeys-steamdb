# Changelog

What changed in each version. The newest is at the top.

## 1.11.23

### Changed

- The README links to the Chrome Web Store and Firefox Add-ons. It also says more about why a key does nothing or flashes amber, which shortcuts need Steam in English or Polish, how to allow the Steam store in Firefox, and what is kept about your last 10 shortcut presses.
- The bug report form asks you to refresh the page only after an update from 1.11.18 or older.

### Fixed

- In the settings, a click at the bottom edge of the window reaches the switch or button there again. Since 1.11.21 the message line lay over it, empty and invisible, and took the click. In the toolbar popup that was the "Open the store page in a background tab" switch.

### For developers

- `docs/ARCHITECTURE.md`: the steps for a new setting, shortcut or kind of Steam page name every place and test they touch, wrong facts are corrected, and the two longest paragraphs are lists.
- Two tests that look at the flash stop the pretend clock first, so they no longer fail by chance on a busy computer.

## 1.11.22

Nothing changes for people using the extension. This version is for whoever works on it.

### For developers

- `hover-target.js`, `key-press.js`, `page-bridge.js` and `content.js` start with `// @ts-check` now, and `npm run typecheck` (and GitHub) checks them with the rest. The press plan and the edges `content.js` hands in are typedefs, and `DecidePress` has a case for sending and throws on a way of running a press it doesn't know, instead of sending it to Steam's page.
- The tests that need the real extension are their own Playwright project, `chromium-extension`, so Firefox no longer reports nine skipped tests. On GitHub, the two that depend on what Chromium can report (the stopped background script, the install warnings) fail instead of skipping.
- A second `npm test` in the same folder stops at once and says which run has `dist/`, instead of deleting the first run's build.
- Temporary folders for the build, bump and extension tests are in `test-results/`, which Playwright empties, not left in the system temp folder. One `PressUntil` and one `ResultsOf` in `tests/extension.spec.js` replace the copies.
- The check for paths from someone's own computer catches backslashes and any letter case, and the pattern has its own test.
- `bump.ps1` can be run again with the exact version after a run that stopped half way: files already at the version are left alone, the others are changed.
- Every job in both workflows runs on `ubuntu-24.04`, not `ubuntu-latest`, and a test checks they all match. The docs say the ZIP is the same byte for byte only with the same PowerShell and .NET, and the files table lists `.npmrc` and `dependabot.yml`.

## 1.11.21

### Changed

- The flash after a shortcut is easier to see. It's a 3px ring drawn inside the button or game, with a thin dark edge so it shows on SteamDB's light theme too, and set as important so a page's own styles can't turn it off or clip it. Blue is still "it worked". Amber is now dashed, so in Windows high contrast mode, where colours are replaced, it still differs from the solid one.
- The bug report details tell two ignored presses apart: "too soon after the one before" (the cooldown) and a new "Steam hadn't answered the one before yet". A press dropped while it waited for SteamDB's popup is now recorded as that, not as "nothing under the mouse". The sentences for no-listener, opened-directly and not-a-store-link now say what is true since 1.11.19.
- The welcome on the settings page names your own Store key, or says the Store shortcut is turned off.
- The README, the bug report form and the troubleshooting section are up to date: open tabs update by themselves (only from 1.11.18 or older needs a refresh), the amber results the details can show, the bracketed page kind and language, and what "takes it over" means for a browser shortcut.

### Fixed

- On the settings page, the blue buttons inside the welcome and the "can't read your settings" notice had a contrast of 4.2:1 and 4.4:1. They sit on a solid base now, 4.8:1 everywhere.
- The message bar keeps its height when it's empty, so a message appearing or fading no longer moves the page under the mouse. Reset keeps one width before and after its first click. The × next to a shortcut is dimmed, not gone, while the settings are locked.
- Comments and notes in the code that pointed at the wrong test or the wrong script.

### For developers

- `DecidePress.FLASH` holds the ring's width and edge too. The contrast test checks the flash colours against the edge and that the blue buttons have a solid base, and the flash, the message bar, Reset, the × and the welcome have tests on the settings page and the mock pages.

## 1.11.20

### Changed

- W and R on a store list, a recommendation box or a sale page now wait up to 5 seconds for Steam's own answer, and flash blue only once Steam's server has taken the change. If Steam says the request failed, or never answers, the game flashes amber and the bug report details say which.
- On a game page, a key with no button there flashes the game's title amber (Q stays silent, you're already on the store page). A game page where none of Wishlist, Follow and Ignore can be found, because you're signed out of Steam or Steam changed the page, is recorded as that, not as "nothing here".
- SteamDB's popup is found from its link to the game's store page, so a translated SteamDB still works.
- The bug report details add where on the page a press happened and the page's language, after the sentence, like `[capsule, no-option, pl]`.

### Fixed

- A capsule's "..." menu button had to be marked as opening a menu: a carousel arrow, a Follow button or a sale tile's Wishlist button beside it can no longer be taken for it, and a container with two games is never one capsule.
- The older boxes' own buttons also find the Polish Follow, Following, Ignore, Ignored and Add to wishlist.

### For developers

- The fake GDynamicStore in `tests/pages/dynamic-store.js` can succeed, fail or never answer (`store: 'succeed' | 'fail' | 'never'`), and `tests/pages/steam-game.js` can build an owned game.
- `tests/package-scripts.node.spec.js` checks that the page script's menu patterns match every word of the finders' label table, and that each Steam id and class the finders look for is in a saved real page or on the list of ones that aren't yet.

## 1.11.19

### Changed

- After an update, tabs that were already open get the new version right away, in Chrome too: the shortcuts follow your settings again, Q opens the store page in the background and presses are kept for the bug report, without reloading the tab. Coming from 1.11.18 or older, reload those tabs once, as before.
- Q waits up to 5 seconds for its tab to open instead of 1, so right after a browser restart a slow start doesn't flash amber, and pressing Q again doesn't open the page twice.
- Presses in private windows aren't kept for the bug report details.
- Q only opens game, package and bundle pages on the Steam store.
- The part that clicks inside Steam's own page no longer runs on the sign-up, cart and add-funds pages either.

### Fixed

- A page element with the right name could stop the part that clicks inside Steam's page from starting.
- That part now ignores events that didn't come from one of your key presses.

### For developers

- `tests/background.node.spec.js` runs background.js in Node through the new `OpenBackground` and `Install( page, reason, previousVersion )` helpers; the install tests moved there from `store-opener.spec.js`.
- The mock pages leave out a content script where the manifest's `exclude_matches` say so.
- `tests/extension.spec.js` updates the real extension in place (Chrome's `Extensions.loadUnpacked`, with `--enable-unsafe-extension-debugging`) and checks open tabs run the new version once.
- `PageBridge.STORE_ANSWER_MS` (5 s) is Q's wait, and `Follow` takes the wait as a third argument.
- The fake extension API has `runtime.id` (gone with `contextInvalidated`), `sendThrows` and `incognito`.
- The "custom shortcuts replace the defaults" test uses Shift + J, so it passes in Firefox on Windows too.

## 1.11.18

### Changed

- Right after installing, the extension waits for your synced settings before it writes anything to sync. Changes you make meanwhile stay in this browser, and the settings page says so under the sync switch. If your synced settings arrive different from them, it asks which ones to keep. After a day with nothing arriving, the next change is synced as usual.
- When your synced settings can't be read, the button is now "Turn sync off in this browser". It goes back to this browser's own earlier settings when it still has them, or the defaults, and it isn't offered when sync is already off, since it couldn't help.

### Fixed

- Installing on a new computer and changing a setting before sync had caught up could upload the defaults over your shortcuts on every other computer.
- Holding Enter on a shortcut's key no longer records Enter as the new shortcut, and holding it on Reset no longer counts as the second click.
- When turning sync on uploads your settings but can't finish, the message says they were uploaded, not only that sync couldn't be turned on.
- Screen readers no longer hear the "couldn't read your settings" alert again with every key press, locked keys don't say "Click to change", focus goes to the tab you were on after turning sync off, and the "Press the new shortcut" prompt stays until you press a key.

## 1.11.17

### Changed

- When your synced settings can't be read, the settings page offers a button to use the defaults in this browser for now. Sync is turned off here and your synced settings are left untouched.
- Steam's own page script is no longer added to Steam's login, checkout and account pages.
- The bug report details give press times to the minute instead of to the millisecond.
- The status line on the settings page sits on a full-width bar, so it no longer covers the text under it.
- Hover effects only show with a mouse, long buttons wrap instead of running off the edge, and grey text is a little easier to read.
- Tooltips and messages say "the Store shortcut" rather than a key that you may have changed, and the status line and the key's name say the same thing while a row waits for a key.
- The welcome page only asks you to reload tabs the browser put to sleep.
- The README and the build script say only what holds: the README describes the Steam menu shortcuts in the settings page's words, and the build comment no longer promises the same ZIP on any machine (the attested ZIP is the one CI builds).

### Fixed

- One rule now decides which shortcuts can be stored, both for a key you record and for settings that come from sync. A synced shortcut that's a lone modifier, a bare Escape, Backspace or Delete, or has a blank or invisible name falls back to its default.
- A sale tile's wishlist button is never taken from text in someone's review.
- If copying the bug report details is blocked, the box with the text scrolls into view so you can copy it yourself.
- A key that's turned off no longer looks pressed in when you click it.
- The bug report details only print stored text that's short and on one line.
- The capsule menu finder presses the button that says it opens the menu, not any lone button nearby (a carousel arrow could be pressed before). A button with only an icon is found by its label even with spaces and line breaks around it.
- While recording a key, letting go of one modifier while holding another shows the one still held, so the row can't show one combination and record another.
- The bug report details no longer break on a damaged key log, and a bad stored value no longer stops new presses being logged: records that aren't text in every field are left out.
- If a handler in the Steam page throws, the press is answered "unavailable" at once instead of waiting out its second.

### For developers

- The press session takes its page watching and timers once, when it's made, and the page bridge makes the press ids.
- The cooldown slider names the cooldown group it sets, and the welcome page's address has one name in `shared.js`.
- `IsStorableShortcut` in `shared.js` is the one storable-shortcut rule; the rulebook calls a key that fails it `unusable` and exports `BROWSER_SHORTCUTS`.
- `shared.js`, `store.js` and `rulebook.js` are type checked (`npm run typecheck`, also in CI).
- The release builds the ZIP again and only signs it if its SHA-256 matches the tested one. Node 24 comes from `package.json`, and CI checks the packages' registry signatures. The workflows use checkout 7.0.1, setup-node 7.1.0 and upload-artifact 7.0.2, still pinned to exact commits.
- A security policy (`SECURITY.md`), and issue forms that point security problems to a private report and warn against pasting private things.
- `docs/ARCHITECTURE.md` covers setup, running one test, debugging, recipes for common changes, where each message lives, what a page's own scripts can see, and making a release.
- Notes on what the longest functions do, and comments that say what's true, including what the press id's random part really stops: guessing ahead of time and clashes, not a page that reads it as the event is sent.
- Tests cleaned up, and new ones for everything above: carousel arrow beside a menu button, an icon-only button, a partial modifier release, a damaged key log, a throwing handler, the README wording, the storable-shortcut rule, review text on a sale tile, the use-defaults button, the blocked-copy scroll and the excluded Steam pages.
- Looked at and left alone: the status line sticking at the bottom of the About tab (it only shows while a message is up, and the short popup needs it), an `OpenOptionsPage` width option (no clear saving), test-only exports in `rulebook.js`, the blind sleeps in two packaged tests, a CODEOWNERS file, a newer Firefox for Android minimum, when the SteamDB popup counts as seen, a saved real SteamDB page, the key edge's contrast, and a seeded random test.

## 1.11.16

### Changed

- The settings page keeps a row's key and button on the right edge at narrow widths (at 320 px they used to wrap under the name on the left), and the shortcut and options panels clip their rows to the rounded corners.
- The red "couldn't read" notice has the same padding and edge as the welcome, both footer buttons have the same raised edge, and a key being recorded is always blue, even if it also has a warning.
- Four switch tooltips are sentences instead of echoes of the label, and two messages are plainer: "Couldn't get the details" and "Couldn't turn sync on" or "off".

### Fixed

- A press held back for SteamDB's popup that is then dropped (settings can't be read, or you turned the shortcut off meanwhile) now leaves a "no target" line in the bug report. Before it vanished without a trace.
- The two answer buttons of the sync question lock while the change runs, so a double click is one change, and keyboard focus goes back to the switch if it fails.
- The id that names the page's answer to a Steam press has a random part, so a hostile store page can't guess it and send a fake "done" first.

### For developers

- `PressSession.Press` takes the page's parts (`edges`) and builds the carry-out itself with `PageBridge.Perform`, joining the cooldown's start and finish to it, so `content.js` can't forget it. `Wait` takes a `dropped` callback. Tests now press keys through the real `Perform` with pretend page parts, including that a Steam group is freed when the page answers.
- Comments and the glossary say the keys are off, not on the defaults, when settings can't be read; the glossary lists `busy`; the long `content.js` / `steam-page-click.js` bullet in ARCHITECTURE.md is five short ones.
- New tests: a 320 px key position, notices, buttons and recording over warned, the sync double click and locked answers, a focus ring for every kind of control, a message that says which way sync was being turned, and two press ids that differ. The 320 px check also runs with the unreadable notice, the sync question and a recording key showing. `NARROW`, `POPUP`, `STATUS_MS`, `SLIDER_SAVE_MS` and `RESET_CONFIRM_MS` come from one place in the tests (the waits are read from `settings-page.js`).
- Looked at and left alone: moving the tests of `Wait`, `Started` and `Finished` behind `Press` and dropping their exports (the state machine tests are the useful ones and `Decide` is the session's real interface, so it would only move tests), the four lists of result names (a package test already catches drift), id lookup helpers, the flash colours in the press decision, and a sender address check in `background.js` (the link allowlist is the real guard).

## 1.11.15

### Changed

- A key with a warning keeps its amber edge while you press it, the bug report box has a border you can see (the same as the slider's track, with a hover), and a long message in the status line, a switch label or the "couldn't read" notice wraps instead of running off the side at 320 px.
- The Not affiliated note says "uses the same options Steam's own menus use" instead of "calls the same functions".

### Fixed

- A key press waiting for SteamDB's popup to redraw no longer breaks if your settings can't be read at that moment, and a shortcut you turned off in another tab during the wait is no longer still honoured.
- The sync switch no longer flips off and on again while turning sync on.
- On Steam, a Wishlist, Follow or Ignore press now waits for the page's answer before the next one is allowed. Before, a quick second press (after 0.5 s) could close the first press's menu, which waits up to 0.8 s.
- A synced shortcut whose key name or label has a line break or other control character keeps its default, so it can't add a fake line to a pasted bug report.

### For developers

- `DecidePress` takes a `busy` set and `PressSession` has `Finished( plan, at )`; `PageBridge.Follow` calls a new `finished` effect once when a press is answered or gives up, and a press nobody reports finished stops counting after twice `ANSWER_MS`. `Wait` takes the gate as a function so it is judged again against the latest settings.
- New tests: the wait with settings missing or changed, the sync switch during a change, a busy Steam group, `finished` called once, a long message at 320 px, reduced motion and forced colours, a label with a line break, and every cooldown group having a length.
- The hover target tests use the real arrow and menu button characters, and the switch size test builds its numbers from one `KNOB` constant.
- Looked at and left alone: stopping a tab left open after the extension is disabled (a script cut off from its extension can't tell an update from a removal, so there is nothing reliable to act on), one read failure contract for every reader, a storage read per typed letter, and AZERTY labels.

## 1.11.14

### Changed

- The settings page is a little tighter: padding and gaps follow a small spacing scale, so the page is about 30 px shorter in the popup.
- Both bug report tooltips say "last 10 shortcut presses", the welcome's × just says Close, and "The other settings are replaced" reads plainer. A test ties the number 10 to what the extension really keeps.
- The tab underline eases like the tab's text, and a long key combination wraps inside its key instead of pushing the page sideways.

### Fixed

- When your settings can't be read, the shortcuts now stay off until a read works. Before, the key script fell back to the factory defaults, so a shortcut you had turned off (or a Steam store switch you had turned off) came back to life.
- Typing in a text box inside a shadow root no longer has its letters swallowed by a shortcut.
- A key event without a key name (Chrome sends one when you pick from its autofill list) no longer breaks a row that is waiting for a key.

### For developers

- The press plan says where a store tab opens (`run.open` plus `run.background`), so `content.js` only carries it out and a Node test checks both settings.
- `IsInUse( setting, settings )` in `shared.js` is the one rule for "does this setting do anything", used by the cooldown, the sync check, the bug report and the settings page. `hover-target.js` has one `GamesIn( container )` for "which games does this part of the page link to".
- `options.css` has `--space-` tokens next to the `--font-` ones, and the no-stray-values test covers spacing and the `font` shorthand. The slider's knob nudge is worked out from `--knob`.
- New tests: a failed read leaves the keys alone and recovers, typing in a shadow root, a long key at 320 px, the knob's centring, a keyless key event, and the bug report number.
- The two real-extension polls use Playwright's `intervals` instead of sleeping, and the page-bridge answers test waits on the first answer instead of a 10 ms loop.
- Looked at and left alone: pulling the flash bookkeeping into its own function (two browser tests already check a double flash restores the outline, so it would only move code), and two guesses about the settings page that turned out to be on purpose (a save clears old red messages, and the warning is spoken with the next "Saved", both already tested).

## 1.11.13

### Changed

- The switch tooltips say what the switch is for and no longer repeat the note under it. Reset's message now says "Click again within 4 seconds", like its button.
- The README screenshot shows the page as it looks now.
- Dependabot only proposes a version once it is 7 days old, and installing packages never runs their own scripts (`.npmrc`).

### Fixed

- On a Steam store tile or box, the shortcuts no longer press a "Add to wishlist" button that belongs to the game next to it, or one inside a game's description or a review. If the box's own button isn't found, nothing is pressed.
- When the settings page is locked (the settings couldn't be read), a slider that was moved but not saved yet is dropped, and letting go of it saves nothing.

### For developers

- New finder tests for every way a press could reach the wrong game: SteamDB's two popups, a row linking many games, two Wishlist buttons, a capsule with more than one button, sale tiles (with and without Steam's button ids) and look-alike links in a description.
- Every font size in `options.css` is a `--font-` token, and a test checks none is written out anywhere else.
- A test goes through every kind of event a locked settings page can get and checks none of them changes anything. The About tab's message and both tabs are tested in a popup sized window.
- `docs/ARCHITECTURE.md` says the page is dark on purpose, what the finders refuse to press, and that `v*` tags want a tag ruleset on GitHub.
- Looked at and left alone: moving the settings page's shown and stored copies into `SettingsPage` (it would only move code that `Dispatch` already tests), and the tests' remaining short waits (each is a gap between retries or waits to see that something does not happen).

## 1.11.12

### Changed

- Every switch on the settings page has a tooltip. The cooldown note names both Ignore keys, the Open in a background tab note says what on and off do, and the Support text points at the button at the bottom.
- Each release's ZIP now has a signed build record. To check a download came from this repository's release workflow, run `gh attestation verify <the zip> --repo razingo/hotkeys-steamdb`.

### Fixed

- In Windows high contrast mode the Buy me a coffee and GitHub buttons at the bottom keep an edge instead of turning into bare text.

### For developers

- `PressSession.Press` takes a key press from the key to the plan to carry out: it waits for the settings, works out which shortcuts are active once per settings change, and holds the key for a redrawn SteamDB popup or carries the press out at once. `content.js` keeps the trusted-key check and the page's own parts, and a Node test covers wait versus carry.
- The workflows keep no checkout token after the checkout, the test job installs with `--ignore-scripts`, and only the release job can write (a test checks all three). The release job signs the ZIP's build record with a pinned `actions/attest-build-provenance`.
- The switch's size and slide follow the `--knob` token. New tests: forced colours, a 320 px wide window, the switch geometry, and a contrast check of every text colour on the page (not just the buttons). The docs test fails on a stray control character, which repairs a path in `docs/ARCHITECTURE.md`.
- The About tests stub the clipboard for each outcome. One test that only read link addresses is gone.
- `KeyLog` defines its read once, `content.js` one flash choice, and `Slider` and `Switch` in `shared.js` are `const`.

## 1.11.11

### Changed

- Buttons, tabs and the × ease their colours in and press down a pixel like the keys do, and the bug report's sentences use the same wording as the page ("couldn't", "isn't"). The Shortcuts and About tabs have tooltips.

### Fixed

- A key event made by a web page itself no longer presses your shortcuts. Only keys you pressed count.
- A shortcut that arrives through sync is checked, and one with a very long key name or label keeps its default.
- The Steam link check also refuses an address with a username, password or port in it.
- Reset's message ("Click Reset again within 4 seconds") stays up for the whole wait. It used to fade after 3 seconds while the button still waited.
- Hovering the cooldown switch no longer paints its half of the block brighter than the slider's half. A locked switch shows an arrow, not a hand. A refused key's message and a warning sit the same distance under their row, and a refusal starts with a ✕ like a warning starts with ⚠, so it doesn't rely on red alone.

### For developers

- `KEY_RESULT_KINDS` in `shared.js` is the one list of what a press can end as: who makes each result and which ones collapse into one record in the key log. `store.js` and `key-press.js` read it instead of typing names, and a test checks it against the other lists and the bug report's sentences.
- `PageBridge.Perform` carries out a press plan in order (hold the key, start the cooldown, flash, record, run it) with the page's parts handed in, so the order is tested in Node, and it refuses a way of running it doesn't know before doing anything. `content.js` only builds those parts.
- `options.js` throws on a settings effect it doesn't know, and a test keeps the effects `SettingsPage` can ask for the same as the ones `options.js` handles. A status can carry `fadeMs`.
- The workflows pin each action to a commit (a test checks it), `.github/dependabot.yml` asks for weekly updates grouped for actions and npm, and the `cross-spawn` audit warning is fixed.
- `options.css` has tokens for the shadows, the knob and the colour-change time, and a test checks no colour is written outside `:root`.
- Tests: faked key events, hostile store links, synced shortcut shapes, the look of rows and switches, and Perform. Two duplicate tests and a blind sleep are gone, and the unused `unit` on the slider setting too.

## 1.11.10

### Changed

- The settings page and the bug report details say "shortcut presses" everywhere ("Last shortcut presses (times in UTC):"). The Reset button's tooltip no longer lists the keys and says the cooldown is put back too. The two bug report messages read "Copied, now paste it into your bug report" and "Copying was blocked here, but the details below are selected, so press Ctrl + C".
- The custom cooldown row and its slider highlight together as one block, and the settings page can be a bit narrower.

### Fixed

- An empty `aria-describedby` on the settings page is gone.

### For developers

- Dead code is gone: the slider's `slider-down` state and `dragging`, `Phase` in `page-bridge.js`, a leftover pointer listener in `options.js`, and comments that described code from before the splits. `ErrorText` in `shared.js` replaces three copies of the same one-liner.
- `SettingsPage` arms the status fade itself (`armStatus`), so `options.js` only runs the timer.
- `PageBridge` has `SendEvent` and `OpenStore`, which take the page's edges as arguments, and `content.js` no longer wraps them. One `HOW` table in `page-bridge.js` says what each way of pressing a button means, and a test checks `hover-target.js` only uses ways that are in it.
- `rulebook.js` is wrapped like the other helper scripts, so only its shared names are global.
- `tests/options.spec.js` is split into `options-shortcuts`, `options-settings` and `options-about` specs, with 14 duplicate tests removed. `tests/helpers.js` re-exports four files in `tests/lib/`, and `tests/package.node.spec.js` is now four topic specs.
- Specs that run in Node are named `*.node.spec.js`, and `playwright.config.js` picks them by that name. Fixed sleeps in the tests wait for the thing they wanted instead.
- `tests.yml` can be called, and the release workflow runs it before building. `build.ps1` makes the same ZIP every time. `bump.ps1` checks its change to `manifest.json` and only adds the heading a bump needs. A test checks the list of Node specs in `docs/ARCHITECTURE.md`.

## 1.11.9

### Changed

- In Windows high contrast mode, the buttons have borders, the top and bottom bars and the message line use the system colours, and the key being recorded, the Reset button waiting for its second click and the open tab are highlighted. The Cooldown label is easy to read there.
- The cooldown slider's track shows at its lowest value, and a shortcut that works but has a warning (such as Ctrl + F) has an amber edge on its key, so it doesn't look like a healthy one.
- The Steam store note in the settings is shorter, and the welcome heading is a bit bigger.
- The README says one thing about where to get the extension and uses one name for the T shortcut (Ignore: played elsewhere). <kbd>Tab</kbd> is described as cancelling, like <kbd>Esc</kbd>. The developer and release steps and the technical "How it works" moved to `docs/ARCHITECTURE.md`.

### For developers

- `PressSession` in `key-press.js` keeps the cooldowns and when a popup was last seen, and runs the wait for a popup that's being redrawn. `content.js` only gives it the page and does the plan. A plan has a `warn` flag instead of `content.js` checking for a result.
- `SettingsPage` decides when a moved slider is saved (`slider-down`, `slider-input`, `slider-release`, `slider-timeout`, and the `armSlider` and `clearSlider` effects). `options.js` only runs the timer.
- `Step` and `StoreStep` in `page-bridge.js` are one state machine with two meanings for an answer.
- `FindHoverTarget( site )` is told the site by `content.js` instead of reading the address.
- `defaultKey` is on each `SHORTCUT_ACTIONS` entry, and the defaults are built from the list. Settings are copied with `structuredClone`.
- `key-recorder.js` is new, split out of `settings-page.js`. Both share only a few names now.
- A package test runs each script and checks which names it adds to the global space, instead of reading its text.
- Tests of plain scripts, now including the settings store, run in a `node` Playwright project with no browser. The pretend extension API is in `tests/fake-extension-api.js`.

## 1.11.8

### Changed

- The settings page opens still: the switches no longer slide into place each time the popup opens.
- The cooldown slider is labelled just "Cooldown", has a tooltip, and its focus shows as a ring round the knob. The focus ring on a switch that's on is white, so you can see it.
- Wording: the sync question says "Sync turns on once you pick", the section is "More settings" (and "Settings:" in the bug report details), a warning says it "does Follow instead", every refusal ends "Pick another key.", and the copy hint names only your system's key. Every button now has a tooltip, including the key buttons, Copy, Clear and the two sync choices.
- The README is for people using the extension. How the code is put together moved to `docs/ARCHITECTURE.md`.

### Fixed

- A refused key's red message no longer stays on its row after you've moved on to another one, and a warning on a saved key shows once, on its row, instead of twice. Screen readers still hear it after "Saved".
- The Reset button turns amber on the first click even while the mouse is still on it.
- The key box no longer grows while it waits for a key, the status bar's shadow no longer covers the last button, and the shortcut text wraps before the controls squeeze it at narrow widths.

### For developers

- A leftover screenshot script (`tests/zz-shot.spec.js`) that slipped into 1.11.7 is gone, and a check now fails if any tracked file has a path from someone's own computer in it.
- `shared.js` is split by job: `rulebook.js` (key rules, platform, `ActionForKey`) and `store.js` (`SettingsStore` and `KeyLog`, both on one `Changed` helper) are new. `shared.js` keeps the facts and is the only script `background.js` loads. The result sentences moved to `diagnostics.js`, and helpers only one place used are private.
- `PageBridge.Follow` takes an answer at any time, so `content.js` no longer holds early answers. `StoreRequest` and `IsStoreRequest` make and recognise the open-store message.
- `KeyLog.Start( { action, site } )` returns a press with `record` and `settle`, replacing the ids and console lines in `content.js`. `DecidePress.AfterWait` and `DecidePress.FLASH` are new.
- `SettingsPage` returns one `change` effect (plain data, applied by `ApplyChange`), and the status fade and an error's end come in as `status-timeout` and `pointer` events. `PageView`, `SettingsView` and `SliderView` say what everything shows, and any slider in `SETTINGS` is wired from its entry.
- The hover target finders all return `{ appid, actions, game }` through `PressButtons( how, buttons, about )`, with a `Shown( root, selector )` helper. `steam-page-click.js` answers through one `Report` and a table of events, and a page test sends it every event `PageBridge` knows.
- Tests that need no page run once in Node (`LoadScripts` and `NodePage` in `tests/helpers.js`) instead of in two browsers. `shared.spec.js` became `rulebook.spec.js` and `key-log.spec.js`, the mock-page helpers are in `helpers.js`, three end-to-end tests that repeated a finder test are gone, and the flash colours, timings and shortcut lists are read from the scripts instead of their text.

## 1.11.7

### Changed

- The cooldown slider looks like the switch above it, with a blue track up to a white knob, and the switch and its slider light up and dim together. It's saved a moment after you stop moving it, so dragging it or pressing an arrow key a few times says "Saved" once instead of every step.
- The settings say "cooldown" everywhere instead of "break", and the numbers in the notes always match what the extension really does.
- Screen readers no longer hear the slider's number twice.
- If the settings come from another browser where "Change the cooldown" is off, a different slider setting there doesn't make turning sync on ask which settings to keep.

### Fixed

- On steamdb.info, a key pressed while SteamDB redraws its popup is now always kept from the page while it waits, and a key pressed long after the popup has gone reaches the page straight away.

### For developers

- `DecidePress` decides the SteamDB popup wait (`popupSeenAt` in, `wait` in the plan, `DecidePress.POPUP_WAIT_MS`), so `content.js` only watches the page, once per frame.
- Every setting that isn't a shortcut is one entry in `SETTINGS` in `shared.js` (replacing `OPTIONS`), with its default and how to check what was stored. Defaults, loading, the sync comparison and the bug report details all loop over it. The page's controls are marked `data-setting`, and every change is one `set` event.
- `settings-page.js` has `SettingsView` for the switches and the slider, and `SecondsText` for writing times. A package test checks the README's numbers and switch names against the code.
- `page-bridge.js` owns how `content.js` and Steam's page talk: the event names (`EventFor`), the answers, the attributes and `Follow`, which follows a press until it's answered with the timers handed in. It now loads before `key-press.js`.
- `KeyGate` moved to `key-press.js`, and `ShortcutFromEvent`, `KeyLabel` and their key tables to `settings-page.js`.
- The tests read the cooldowns and waits from the extension's own scripts instead of with regexes, and `options.css` lost a few duplicate and unused rules.

## 1.11.6

### Added

- **Change the cooldown** in the settings: a switch that shows a slider for the break between Wishlist, Follow and Ignore presses, from 0.25 to 2 seconds. Store keeps its own 1-second cooldown.

### Changed

- The cooldown shared by Wishlist, Follow and both Ignores is half a second now, down from one.

### Fixed

- On steamdb.info, Store (or any key) pressed right after Wishlist, Follow or Ignore did nothing, because SteamDB redraws its popup for a moment then. The key now waits up to a second for the popup to come back.

### For developers

- The cooldown lengths moved from `key-press.js` to `shared.js` (`STORE_COOLDOWN_MS`, `STEAM_COOLDOWN` and `CooldownsOf`), and `DecidePress` takes them as `cooldowns`. The settings have two new fields, `customCooldown` and `steamCooldownMs`, and the bug report details show the cooldown.

## 1.11.5

### Changed

- The blue or amber flash after a key press sits just outside the button instead of on its edge, so it's easier to see on buttons that have a light border of their own.

### For developers

- The README shows the settings popup. `npm run readme-image` takes the picture again from the real page; a normal test run leaves it alone.

## 1.11.4

### Changed

- The settings page lines up: on a wide tab, the title and tabs sit in the same column as the settings. The message bar at the bottom spans the window with a soft shadow, instead of a box with content showing beside it, and the options are one list like the shortcuts.
- An "Off" shortcut is an empty dashed slot instead of a greyed key, so it can't be mistaken for a locked one. Locked controls don't light up on hover, keys press down when clicked, and option rows light up under the mouse.
- One look throughout: option titles in white like shortcut names, one corner size, the welcome and "couldn't read your settings" as notices like the others, and the key being recorded keeps its font.
- Button text stays readable on hover: Steam's blue and green stop a shade darker, so every label reaches at least 4.5:1. That includes the green "Buy me a coffee" button at rest.
- A refused key's message shows once, on its row. Screen readers still hear it.

### For developers

- options.css names its colours, corners, column and fonts in `:root`; no colour literal is left outside it. The two × buttons share `.icon-button`, the footer buttons `.btn-footer`.
- New tests: text contrast on the coloured buttons and keys (read from options.css), the Off slot, the key being recorded staying blue under the mouse, and the refusal being spoken only.

## 1.11.3

### Changed

- Clearer wording on the settings page: Reset's tooltip says what it puts back (sync stays as it is), each × says which shortcut it turns off, and T's description says it works on Steam game pages only.
- The bug report form is shorter: the details from the extension come right after "What happened?", and the browser, system and version questions are optional, since the details include them.
- The bug report details explain "not here" and "waiting" more clearly.

### For developers

- Docs and comments brought in line with the code (README, glossary, and comments in content.js, key-press.js, steam-page-click.js, settings-page.js and options.css).
- The test that a page can't fake an answer uses per-press answer names again, so it can fail. Test names, headers and comments describe current behaviour.
- content.js names its flash length (`FLASH_MS`), which the tests read, and records a SteamDB click's "done" from the plan. Two doubled settings page tests are merged into their wiring checks.

## 1.11.2

### Fixed

- When the browser won't put the store page right next to the tab you pressed Q in (that tab just closed, or Steam is in a pop-up window), the page now opens in that same window, instead of whichever window the browser picks.

### For developers

- Real-browser tests (tests/extension.spec.js, Chromium on GitHub) now call the real install step and press keys afterwards, checking each runs once; read the records from Chrome's own storage in every test; and press Q after stopping the background script the way Chrome does (it opened the tab in about 0.2 seconds, well inside the one second content.js waits).
- The tests' stand-in for storage announces changes like Chrome: only real changes, a moment after the write. The stand-in can refuse to open a tab, and the second try and the amber "couldn't open it" are tested.
- background.js catches a failed tab search on install, and its install step can be awaited.

## 1.11.1

### Fixed

- The shortcuts now really work in tabs that were already open when you installed, in Chrome too. 1.11.0 promised it but didn't do it there. The install warning stays the same.
- In the bug report details, "not-here" presses of different keys are separate entries again, so a report shows which keys were tried. The same key pressed again and again is still one entry.

### For developers

- `host_permissions` lists the content scripts' two sites, and a package test pins it to them.
- New tests in real Chromium (tests/extension.spec.js): the background script finds open steamdb.info and Steam store tabs and adds the content scripts to them, and the host permissions add no install warning. The first one failed on 1.11.0.
- background.js notes in its console when a tab can't take the scripts, instead of ignoring it.

## 1.11.0

### Added

- In Chrome, the shortcuts now work in steamdb.info and Steam store tabs that were already open when you installed, without reloading them. Firefox already did this. It needs a new permission, "scripting", used only right after a fresh install; it gives no access to other sites. The welcome now says to press Q, and to reload a tab only if a key still does nothing.

### Fixed

- Pressing Q on a Steam game page (or W on a game you own) flashed the Wishlist or Follow button amber, as if that had failed. 1.10.0's "no button here" flash picked the first button it found as the game; now each part of a page says which element is the game, and a game page, where the whole page is the game, flashes nothing.
- A run of "not-here" presses is one entry in the bug report details, like typing, so they can't push more useful entries out.

### For developers

- `FindHoverTarget` returns the element that is the game (`game`), named by each layout. `DecidePress` flashes that for not-here.
- background.js adds the manifest's content scripts to open tabs on install, Chrome only. content.js and steam-page-click.js run once per page even if added twice.
- New tests: each layout's game element, Q on a game page, injecting on install and not on update or in Firefox, and a second copy of content.js.

## 1.10.0

### Added

- After a fresh install, the settings page opens with a short welcome: reload any steamdb.info and Steam store tabs that were already open (the browser doesn't add the extension to them), then hover a game and press Q. It also says that on SteamDB, Wishlist, Follow and Ignore need the SteamDB extension. Updates don't open anything.
- Pressing a shortcut over a game that has no button for it (on SteamDB without the SteamDB extension, say) now flashes the game amber, and the bug report details say "not-here" with what it means. The key still goes to the page, as before.

### Changed

- While a shortcut waits for a new key, Tab and Shift + Tab now stop waiting and move on, like everywhere else, instead of showing "Tab is needed to move around pages" and keeping you there. Escape still cancels too.

### Fixed

- A failed "Copy details for a bug report" now says why instead of doing nothing.
- The bug report details' "waiting" sentence no longer blames Steam's page for a Store press.
- The About tab and the README now say what T does too.

### For developers

- KeyLog no longer keeps a remembered copy of its list: it reads, changes and writes only if the list changed, one change at a time.
- `not-here` joins `DecidePress.RESULTS` and `KEY_RESULTS`.
- background.js opens `options.html?welcome` on install, and options.js shows the welcome when the address says so.
- Every script starts with a `// Needs:` line, and a package test checks it lists exactly the shared names the file uses. The description test checks full action names.
- The README's release example reads the version from manifest.json.

## 1.9.2

### Changed

- Needs Chrome 121 or newer (or Edge, Brave, Opera and other Chromium-based browsers of the same age). It said 111, but Chrome before 121 refuses to load an extension set up for both Chrome and Firefox the way this one is, so the stores offered it to browsers that couldn't run it.

### Fixed

- Ticking two options one after the other, quickly, could undo the first one. Every change to your settings now waits for the one before it.
- In the toolbar popup, the settings page's messages ("Press the new shortcut for …", refusals, "Saved", errors) were below the bottom edge. They now show on a line at the bottom of the window.
- Q flashes once, when the store tab has opened (blue) or couldn't be opened (amber), instead of blue straight away and amber a moment later. If the extension doesn't answer within a second, Q flashes amber and the bug report details say "no-answer".
- The extension's description names T (Ignore: played elsewhere) too, and the README and the settings page say Follow also works on boxes with their own Follow button.

### For developers

- `InTurn` in `shared.js` runs one store's storage changes one after another; `SettingsStore` and `KeyLog` both use it. `KeyLog` no longer writes when settling a record that's gone.
- `PageBridge.StoreStep` covers every outcome of the store opener, and both steps say when to stop listening. `content.js` follows both with one `Await` helper.
- `DecidePress.RESULTS` and `PageBridge.RESULTS` list the results they make, and a package test checks them against `KEY_RESULTS` both ways.
- `SettingsStore.load()` is gone, along with fallbacks in `steam-page-click.js` that couldn't be reached.
- `bump.ps1` checks everything before writing any file. The README lists both GitHub workflows.
- New tests: two quick settings changes, a failed bump, the tab keys, and the message line in a popup sized window.

## 1.9.1

### Fixed

- On a slow Steam page, a capsule's ⋯ menu could take longer than the extension waited for it. Then W added the game to your wishlist but flashed amber, and the bug report details said "no-answer". Now Steam's page and the extension use the same deadline, and an answer that still comes late corrects the bug report.
- Clicking a shortcut on the settings page to change it now says "Press the new shortcut for …, or Escape to cancel." on the message line, which screen readers hear.
- When "Clear the key presses" fails, the About tab says so instead of nothing happening.
- The bug report details explain each key press in plain words after its result, such as "no-target (nothing under the mouse has a button for this)".
- Typing in a search box no longer writes to the browser's storage for every shortcut letter, which also woke every other Steam tab. A run of presses with "Also on the Steam store" turned off is now one entry in the bug report details too.

### For developers

- New `page-bridge.js`: `PageBridge.Step` decides what each answer from Steam's page, or none in time, means for the record and the flash, and `PageBridge.StoreResult` does the same for `background.js`'s answer. Tested in Node in `tests/page-bridge.spec.js`.
- The page's answers name the press: `hotkeys-steamdb:done:<id>` and `:unavailable:<id>`. The id and how long the page may take go along as `data-hotkeys-press` and `data-hotkeys-wait` attributes.
- The option checkboxes and the About tab's buttons are `SettingsPage` events, and `RecordKey` returns the rulebook's verdict on the key it judged.
- `KEY_RESULTS` in `shared.js` lists every key press result with its sentence, and a package test checks none is missing.
- The tests wait until the scripts have their settings instead of a fixed 50 ms, use the pretend clock everywhere outside the packaged-extension tests, and read the flash colours and timings from the extension's files.

## 1.9.0

### Added

- Works with Steam in other languages. On game pages, W, E, R and T find Steam's buttons by Steam's own ids instead of their English labels, and on sale pages W finds the tile's wishlist button the same way. Store lists already worked in any language. On the front page's newer capsules, W and R work in English and Polish.

### Fixed

- On Steam, the blue flash now always means it worked. The extension used to count a press as done the moment it was sent to Steam's page, so in a tab left open while the extension updated you could get a blue flash for nothing. Now the page answers every press; with no answer within a second, it flashes amber and the bug report details say "no-answer".
- When your settings can't be read, the settings page says so above the tabs and turns off its controls until they can, instead of showing the default shortcuts as if they were yours and then failing with "Could not save".
- With "Also on the Steam store" turned off, the extension no longer searches Steam pages on every shortcut key, and typing in Steam's search box isn't recorded for the bug report.
- A Store press on a link that isn't a Steam store page no longer starts the one-second cooldown.

### For developers

- New `key-press.js` decides what a press does (Steam on or off, the target, the cooldown, the flash and the record) and returns a plan that `content.js` carries out. It never touches the page, so `tests/key-press.spec.js` checks it with plain objects in Node.
- `steam-page-click.js` answers every event with `hotkeys-steamdb:done` or `:unavailable`. A package test checks the event names match on both sides.
- `SettingsStore.watch` passes why a read failed, if it did.
- The mock pages moved out of `tests/helpers.js` into `tests/pages/`, one file per layout. New real samples: a game page in English and in Polish, and a sale tile.

## 1.8.1

### Fixed

- The bug report details: each shortcut press is now one entry. A press that failed a moment later used to show up twice, first as done. And typing a search no longer fills the list, so the press you wanted to report stays in it.
- When your settings can't be read, the bug report details now say so, instead of listing the default shortcuts as if they were yours. They also name Opera, Vivaldi and Brave, which used to show as Chrome, and say the times are in UTC.
- The settings page's messages now show on every tab: on the About tab, "Copied" and "Copying was blocked" weren't visible or read out. Errors such as "Could not save" stay until your next click or key press instead of vanishing after two seconds.
- Turning a shortcut off with × from the keyboard keeps focus on that row. Reset's first click says what it's waiting for, so screen reader users know.
- On a game's page, hovering that same game in a list on the page no longer takes Follow and "Played on Another Platform" away from the page's own buttons.

### For developers

- `content.js` works each press out in one function and records it once; `KeyLog.settle` updates the same record when something fails later.
- New `diagnostics.js` gathers the bug report details itself, from `SettingsStore.read` and `KeyLog.read`.
- `.github/workflows/release.yml` makes the GitHub release when a `v*` tag is pushed: it checks the tag against the version, runs the tests and attaches the ZIP it built. This is the first release made that way.
- Every hover target layout says which game it's about, and one rule leaves the page's own game to the page's buttons.

## 1.8.0

### New

- **Copy details for a bug report**, on the settings page's About tab: your version, browser and OS, which shortcuts are active, and what came of your last few presses, ready to paste into a bug report. The last 10 presses stay in this browser only, with no links or games, and **Clear the key presses** deletes them.

### Fixed

- A ticked checkbox or a clicked button no longer blocks the shortcuts. On SteamDB, using a filter checkbox left focus on it, and W, E and R did nothing until you clicked somewhere else. Only text boxes count as typing now.
- On the settings page, a screen reader now reads out why a key was refused, and a warning about a key you just saved. Each key is also described by its own message when you move to it.

### For developers

- `KeyGate` in `shared.js` decides whether a key press counts, with the cheap checks first. `content.js` works the rulebook's verdicts out once per settings change instead of on every key press.
- Every shortcut press gives a short reason (`KeyLog` in `shared.js`, one `console.debug` line), and `BugReportDetails` in `settings-page.js` builds the copied text.
- `key-recorder.js` is merged into `settings-page.js`: `SettingsPage` takes every event on the settings page and returns one list of effects, and `RowView` gives each row's text and spoken label.
- Every test loads the built extension from `dist/extension`, `build.ps1` ships anything `options.html` loads itself, and CI builds once.
- `hover-target.js` has one finder per layout, sharing one set of helpers, in the same order as before.
- Test samples saved from the real Steam store (the front page and search results, trimmed and with nothing personal left) in `tests/fixtures/`, checked by `tests/real-pages.spec.js`.

## 1.7.6

### Fixed

- Q only ever opens Steam store pages. If the extension refused a link, or its answer got lost, the page used to open it anyway, sometimes as a second tab. Now nothing opens and the game flashes amber. Only in a tab left open while the extension updated does Q still open the page itself, in front, because a page can't open background tabs.
- When a change on the settings page couldn't be saved, it said so but kept showing the unsaved value. Now it shows what's really stored again. "Saved" only appears when something was actually saved.
- A shortcut the settings page shows in red no longer does anything. One case slipped through before: a Shift + Tab saved before 1.5.4 still opened the store page and stopped focus from moving back.
- Flicking the sync switch on and off quickly can't start two sync changes at once any more.

### For developers

- `IsSteamStoreLink` in `shared.js` is the one rule for which links Q may open, checked by `content.js` and again by `background.js`, which now loads `shared.js`. The tests run the real `background.js` (`tests/store-opener.spec.js`).
- `settings-page.js` holds the settings page's own state (the sync switch and its question, Reset, the status after saving) as one function, `SettingsPage( state, event )`, like `RecordKey`. Option checkboxes are marked with `data-option`, so a new option is one line in `OPTIONS` plus its checkbox.
- `ActionForKey` skips shortcuts the rulebook refuses.
- `build.ps1` works out the files to ship from `manifest.json` and `options.html` and unpacks them into `dist/extension`. The tests build first and check that build. New `bump.ps1` raises the version everywhere and adds a CHANGELOG section that the tests won't let through empty.
- The hover target says how a click is done on Steam (`page-click`) and which site it's on, and `content.js` keeps the page event names in one table. Tests skip ahead past the cooldown with a pretend clock, and CI fails a run when a test only passed on its retry.

## 1.7.5

Nothing changes when you use it: every shortcut and every note on the settings page is the same as in 1.7.4.

### For developers

- Who wins when two actions share a key is decided only in `shared.js` now: `JudgeSettings` gives a verdict for every row on the settings page, `JudgeNewKey` judges a key just recorded, and `ActionForKey` tells `content.js` which action a key press means. Callers no longer build their own list of other shortcuts.
- `FormatShortcut` and `ModifierNames` take the OS as an optional input, so the rulebook's messages name keys for the OS they judged for ("Cmd + H" for a Mac, whatever machine runs the tests).
- Comments in `hover-target.js` and `content.js` that described the wrong function or the wrong number of finders are fixed.

## 1.7.4

### Fixed

- On the settings page, holding Space a little longer than half a second while picking a new key saved Space, then started waiting for a key again. Now a key you're still holding is ignored until you let go, however long that takes.

### For developers

- What happens while a shortcut waits for a new key moved from `options.js` into its own file, `key-recorder.js`, loaded only by the settings page. Its one function, `RecordKey( state, event, settings )`, takes a click, keydown, keyup or blur and returns the new state and at most one effect (save a shortcut, or turn one off). The 500 ms timer is gone.
- New `tests/key-recorder.spec.js` feeds it lists of events. The settings page tests now also hold Space and Enter the way a real keyboard does.

## 1.7.3

### Fixed

- With sync on, a change made on another computer could be undone. If it arrived while the settings page here was waiting for you to press a new key, the page ignored it, and saving your key then wrote back its old copy of everything. Now the settings page always shows the latest settings, and each change is made to what's stored at that moment.
- If your settings ever couldn't be read, the next change on the settings page saved the defaults plus that change over them. Now nothing is saved and the page says "Could not save".
- Two changes close together (like turning sync on) could leave an open tab or the settings page with the older of the two.

### For developers

- `SettingsStore` in `shared.js` is the only thing that reads or writes settings: `load`, `update(change)` (read, change, write only if something changed), `watch(callback)` and `setSync(on, keep)`. It replaces `LoadSettings`, `SaveSettings`, `IsSyncEnabled` and `SetSyncEnabled`.
- The on/off options are listed once, in `OPTIONS`. The defaults, loading and the sync comparison are built from it.
- New `tests/settings-store.spec.js` tests the store directly. The pretend storage in `tests/helpers.js` can now fail or delay reads, and `SettingsWith` is built from the real defaults.

## 1.7.2

### Fixed

- On the Steam store, when a game's menu opened but the Wishlist or Ignore choice never showed up, the game flashed as if it had worked and nothing happened. It now flashes amber, like when there's nothing to do. This covers the "..." menu on Steam's newer capsules and the options menu in store lists.

### For developers

- `hover-target.js` finds a capsule's "..." button and sends the event straight to it, so `steam-page-click.js` no longer looks for it a second time.
- `steam-page-click.js` doesn't flash anything any more. When it can't do something it sends `hotkeys-steamdb:unavailable` back, and `content.js` flashes amber on the element it flashed blue, and only for something it sent.
- The test that compared event names by reading the source text is gone; the key-press tests send every event.

## 1.7.1

Nothing changes when you use it: every shortcut does what it did in 1.7.0.

### For developers

- Finding the game under the mouse moved from `content.js` into its own file, `hover-target.js`. Its one shared name, `FindHoverTarget()`, says for each shortcut how it works there (open the store page, click a button, use Steam's own wishlist and ignore functions, or a capsule's menu) and what to flash. `content.js` only listens for the keys and does it.
- Each action in `SHORTCUT_ACTIONS` now has its cooldown group, instead of a separate list in `content.js`.
- New tests in `tests/hover-target.spec.js` call `FindHoverTarget()` directly on the sample pages, without pressing keys or waiting out the cooldown.

## 1.7.0

### New

- The settings page now checks shortcuts that came in through sync too. If one can't work on this computer, its row says why (the browser keeps the key, another action uses it, or it's a Mac Cmd shortcut). Your settings aren't changed, so a Mac shortcut still works on the Mac.

### Fixed

- A synced shortcut the browser keeps for itself said "it will do Wishlist instead", which wasn't true, since the page never gets that key. It now says the browser keeps it.

### For developers

- The rules for which keys can be used live in one place, `JudgeShortcut` in `shared.js`, used both when recording a key and when showing the settings. The OS and browser are passed in, so the tests check Windows, Mac and Linux in Chrome and Firefox on any machine.

## 1.6.0

The first version for the browser stores. Needs Chrome 111 or newer (or Edge, Brave, Opera and other Chromium-based browsers of the same age), or Firefox 140 or newer.

### Changed

- New description in the browser's extensions list. It now says the extension works on both steamdb.info and the Steam Store, and which key does what.

## 1.5.9

Not published to the stores; available from GitHub.

### Fixed

- On a Mac, the settings page warned that the function keys F1, F3, F5, F6, F10, F11 and F12 do what they do on Windows, such as "reload the page" for F5. Chrome on a Mac doesn't use them, so there's no warning for them there now. F7 (caret browsing) still warns everywhere.

### For developers

- Tests for Delete turning a shortcut off, and for what Ctrl + Shift + M is called in Chrome and Firefox.

## 1.5.8

Not published to the stores; available from GitHub.

### Fixed

- On a Mac, the settings page's warnings described several keys by what they do on Windows. Cmd + Y, for example, was called "redo", but it opens your history on a Mac. The warnings now use the Mac's own keys, including ones it didn't know before, such as Cmd + Option + I for the developer tools.
- Ctrl + Shift + M is described as Responsive Design Mode in Firefox, which is what it does there.
- The settings page now mentions that Delete turns a shortcut off too, not just Backspace.

## 1.5.7

Not published to the stores; available from GitHub.

### Fixed

- On a Mac, Cmd + H and Cmd + M could be picked as shortcuts, but macOS uses them to hide and minimize the browser before the page sees them, so they'd never work. They're now refused, and Cmd + H is no longer described as opening your history (that's Ctrl + H on Windows and Linux).

## 1.5.6

Not published to the stores; available from GitHub.

### Fixed

- Ctrl + Q was refused as "the browser's shortcut to quit" on Windows and Linux, where Chrome doesn't use it at all. It's free to use there now. It's still refused where it does quit: Cmd + Q on a Mac, and Ctrl + Q in Firefox on Linux.
- In Firefox on Windows, Ctrl + Shift + Q quits the browser, but could be picked as a shortcut that would never work. It's now refused.
- In Firefox, the message for Ctrl + Shift + N said it opens a private window. In Firefox it reopens the last closed window, and the message now says so.
- Turning sync back on and keeping this browser's settings: open pages could briefly use the old synced settings while the switch happened. This browser's settings are now uploaded first.

### For developers

- Playwright 1.65.1 for the tests.

## 1.5.5

Not published to the stores; available from GitHub.

### Fixed

- On keyboards with dead keys, such as ^ and ´ on a German keyboard or ' and ` on US International, a shortcut on one of those keys was called "Dead" in the settings. It's now named after the key, for example ` (the shortcut itself always worked).

## 1.5.4

Not published to the stores; available from GitHub.

### Fixed

- Shift + Tab could be picked as a shortcut. It's what moves back through a page with the keyboard, so on Steam game pages that stopped working. It's now refused, like Tab.
- A key the browser reports without a key code (some on-screen keyboards and media keys) could be picked as a shortcut, and then quietly turned back into the default the next time the settings loaded. It's now refused with a message.
- Shortcuts no longer fire while you type in any editable area of a page, including the kinds the extension missed before.

## 1.5.3

Not published to the stores; available from GitHub.

### Fixed

- The note under "Also on the Steam store" in the settings named the default keys (W, E, R, T...), even after you'd changed your shortcuts. It now names the shortcuts instead.

## 1.5.2

Not published to the stores; available from GitHub.

### Fixed

- Turning sync back on no longer asks which settings to keep when both are the same keys, just labelled differently by another keyboard layout.
- After answering that question, keyboard focus goes back to the sync switch instead of being lost.

## 1.5.1

Not published to the stores; available from GitHub. Bug fixes on top of 1.5.0.

### Changed

- Turning sync back on now asks which settings to keep when the synced ones differ from this browser's. Before, it switched to the synced ones and changes made while sync was off were lost.

### Fixed

- When a game on the Steam store couldn't be wishlisted or ignored at all, the blue highlight could stay on it.
- On Steam pages that change their address without reloading, shortcuts could act as if you were still on the previous game's page.
- Install instructions: Chrome needs an unzipped folder, not the ZIP.

## 1.5.0

Not published to the stores; available from GitHub. It brings the shortcuts to Steam's own store.

### New

- **New default keys: Q, W, E, R, T** (Store, Wishlist, Follow, Ignore, Ignore: played elsewhere), side by side on the keyboard. Shortcuts you've already changed keep your choice.
- **Steam store game pages:** W, E and R press Steam's own Wishlist, Follow and Ignore buttons. Pressing again removes from the wishlist, unfollows or unignores.
- **"Played on Another Platform":** T picks the second option in Steam's Ignore menu on game pages, without opening the menu.
- **Steam front page and store lists:** hover over a game and press Q to open it, W to add it to or remove it from your wishlist, or R to ignore or unignore it. This works in:
  - the store-list tabs (such as Popular New Releases) and search results
  - Discounts & Events and Your Personal Calendar
  - recommendation rows and boxes ("Since you wish for …", "Under 40 zł", "The Community Recommends", "From Developers and Publishers You Know" and similar)
- **Sale pages** such as Specials: hover over a game tile and press Q to open it, or W to add it to or remove it from your wishlist. Steam doesn't offer Ignore there.
- **"ON WISHLIST" and "IGNORED" badges** update straight away after a shortcut, as with Steam's own menu.
- **Over any other link to a game** on the Steam store, Q opens its store page.
- **Browser-shortcut warning:** shortcuts the browser keeps for itself (such as Ctrl + T) are refused; common ones the extension would take over (such as Ctrl + F or Space) show a warning.
- **New settings:**
  - "Also on the Steam store" turns all the Steam store shortcuts on or off.
  - "Sync settings between your browsers" turns sync on or off, per browser.
- The options are now on/off switches.
- "Reset to defaults" asks for a second click, so a stray click can't wipe your shortcuts.

### Changed

- Steam's buttons are clicked from the page's own context, so Steam's Wishlist button, a `javascript:` link that browsers don't run when an extension clicks it, works.
- The extension now runs on all `store.steampowered.com` pages, not only on steamdb.info. Browsers ask for this access when you install it.

### For developers

- Automated tests with Playwright, in Chromium and Firefox, run by GitHub on every push together with Firefox's add-on validator.

## 1.4.0

Not published to the stores; available from GitHub.

- Renamed to **Popup Hotkeys for SteamDB**, with a new icon.
- The Store shortcut works without the SteamDB extension. Without it, SteamDB's popup only shows the Store button.
- Fixed: shortcuts didn't work in Firefox.
- Settings page: a GitHub link next to Buy Me a Coffee.
- Prepared for the browser stores: Firefox add-on ID, a "no data collected" declaration, store images and a build script.

## 1.3.0

First release on GitHub.

- Keyboard shortcuts for the Store, Wishlist, Follow and Ignore buttons in SteamDB's game popup.
- The store page opens in a background tab by default.
- A settings page to change or turn off shortcuts.
- A 1-second cooldown on Wishlist, Follow and Ignore, so Steam isn't sent too many requests.
