# How the code fits together

For people working on Popup Hotkeys for SteamDB. The [README](../README.md) is for people using it.

## Files

The extension (everything that goes into the ZIP):

| File | Purpose |
|------|---------|
| `manifest.json` | Extension manifest (Manifest V3, Chrome and Firefox) |
| `shared.js` | The facts about the extension: the shortcut list and default keys, the other settings (`SETTINGS`), how long the cooldowns are, what a stored setting may be, and the open-store message. Every other script uses it, and `background.js` uses only this |
| `rulebook.js` | Which keys can be used and which the browser keeps for itself on each OS and browser, who wins a shared key, how keys are named, and which action a key press is |
| `store.js` | Everything kept in extension storage: the settings (loading, saving, sync) and the last few key presses for bug reports |
| `hover-target.js` | Finds the game under the mouse on steamdb.info and the Steam store, and how each shortcut works there |
| `key-press.js` | Decides whether a key press counts and as which shortcut (not while typing in a text box, say), then what it does: whether Steam is turned on, what's under the mouse, the cooldown, the flash and what's recorded, and on steamdb.info whether to wait for a popup that's being redrawn. Never touches the page, so it's tested with plain objects |
| `page-bridge.js` | How `content.js` and Steam's page talk: the event names, the answers and the attributes. Decides what an answer from Steam's page or from `background.js` means for a press (what to record, what to flash, how long to wait) and follows each press until it's answered. Never touches the page, so it's tested with plain objects and a pretend clock |
| `content.js` | Runs on steamdb.info and the Steam store: listens for the shortcuts and carries out what `key-press.js` decides, including watching the page for SteamDB's redrawn popup when it says to wait |
| `steam-page-click.js` | Runs in the Steam store page's own context and does the clicking for `content.js` |
| `background.js` | Opens the store page in a new tab, for Steam store links only, and after a fresh install adds the content scripts to tabs that were already open (Chrome only; Firefox does it itself) and opens the settings page with a short welcome. Uses only `shared.js` |
| `options.html`, `options.css`, `options.js`, `tabs.js` | Settings page and toolbar popup. `tabs.js` only switches tabs (click, arrow keys, Home and End). Messages show on a line stuck to the bottom of the window, so they're in view in the popup too |
| `settings-page.js` | Everything the settings page decides: recording a new key (reading it off the keyboard, refusing, cancelling, ignoring a key that's still held down), the switches and the cooldown slider, the sync switch and its "which settings to keep?" question, Reset's two clicks, the About tab's buttons, what the status line says and what each shortcut row shows and tells a screen reader. When the settings can't be read, it says so and nothing can be changed until they can, so the defaults are never taken for yours |
| `diagnostics.js` | The About tab's bug report details, gathered straight from storage, so they say when something couldn't be read. Each key press is explained with its sentence from `KEY_RESULTS`, which lives there because only the bug report uses it |
| `icons/` | Extension icons (16, 32, 48 and 128 px) |
| `LICENSE` | MIT license |

Around it (not part of the extension):

| File | Purpose |
|------|---------|
| `README.md`, `CHANGELOG.md` | This page, and what changed in each version |
| `docs/` | Screenshots for this README. `settings-popup.png` is taken by `npm run readme-image` (`tests/readme-image.spec.js`) |
| `build.ps1` | Builds the ZIP for the browser stores in `dist/`, unpacked in `dist/extension` too, and removes older builds there. The files come from what `manifest.json` and `options.html` load, plus the license |
| `bump.ps1` | Raises the version in `manifest.json`, the bug report form and `CHANGELOG.md` |
| `tests/`, `playwright.config.js`, `package.json`, `package-lock.json` | Automated tests and the exact versions of the test tools |
| `.github/` | The bug report and idea forms, and two workflows: one runs the tests on every pull request and every push to `main`, the other makes the GitHub release when a version tag is pushed |
| `.gitignore`, `.gitattributes` | Keep builds and test output out of git, and line endings consistent |

## How the files depend on each other

- **`manifest.json`** loads `shared.js`, `rulebook.js`, `store.js`, `hover-target.js`, `page-bridge.js`, `key-press.js` and `content.js` on both sites, in that order (`rulebook.js` and `store.js` need `shared.js`, `key-press.js` needs the rulebook and `page-bridge.js`, and `content.js` needs them all), and `steam-page-click.js` on the Steam store only, in the page's own context. It also points to `background.js` (Firefox loads `shared.js` before it from the manifest; Chrome's service worker loads `shared.js` itself), `options.html` and the icons.
- **`options.html`** loads `options.css`, then `shared.js`, `rulebook.js`, `store.js`, `settings-page.js`, `diagnostics.js`, `tabs.js` and `options.js`, in that order. `settings-page.js` and `diagnostics.js` need the first three, and `options.js` needs all of them. `options.js` and `tabs.js` look up elements by id in `options.html`, and each setting's switch or slider is marked with `data-setting` and the setting's id in `SETTINGS`. Only the settings page loads `settings-page.js` and `diagnostics.js`; Steam and SteamDB pages never do.
- **Every script** starts with a `// Needs:` line naming what it takes from the others, since they share names without imports. A package test checks each list is exact.
- **The helper scripts** keep their top-level names as `var`, not `const`, because Firefox runs each content script file separately and `content.js` couldn't see them otherwise. `store.js`, `hover-target.js`, `page-bridge.js` and `key-press.js` share only a few names each (`KeyLog` and `SettingsStore`, `FindHoverTarget`, `PageBridge`, and `KeyGate` with `DecidePress`) and keep everything else inside.
- **`content.js` and `steam-page-click.js`** talk through page events. Five go to the page, named in `page-bridge.js`: `hotkeys-steamdb:click`, `:toggle-wishlist`, `:toggle-ignore`, `:capsule-wishlist` and `:capsule-ignore`. Every one gets an answer back on the same element, named after the press so it can only settle that press: `:done:<id>`, or `:unavailable:<id>` when the page couldn't do it. The press's id and how long the page may take go along as `data-hotkeys-press` and `data-hotkeys-wait` attributes, removed as soon as the event is sent. `page-bridge.js` decides what each answer means: `content.js` flashes blue or amber, and after a second without one it flashes amber and records "no-answer", because nothing was listening (an old tab after an update, say). The page gives up 200 ms sooner, so its own answer always arrives in time, and an answer that still comes late corrects the record. `page-bridge.js` keeps the five names in one table (`PageBridge.EventFor`), and `key-press.js` flashes amber for a combination that isn't in it instead of sending an event nobody listens for. `hover-target.js` decides everything that can be read from the page's markup (for a capsule, it finds the ⋯ button the event goes to), so `steam-page-click.js` only checks what only the page can see, such as Steam's own wishlist functions. A page test sends every event `page-bridge.js` can send to the real `steam-page-click.js` and checks each one is answered, so the two sides can't drift apart.
- **`content.js` and `background.js`** talk through one message, `open-store`, to open a store page in a new tab. `StoreRequest` and `IsStoreRequest` in `shared.js` make and recognise it, and both sides check the link with `IsSteamStoreLink`. `page-bridge.js` decides what its answer means, the same way as for Steam's page: the game flashes once, when the answer comes, blue if a tab opened. If `background.js` says no, or its answer is lost or doesn't come within a second, nothing more opens and the game flashes amber; only when the extension can't be reached at all (a tab left open during an update) does `content.js` open the page itself. The tests run the real `background.js` behind the pretend extension API, see `tests/store-opener.spec.js`.
- **A new setting** is one line in `SETTINGS` in `shared.js` plus a switch or a slider with `data-setting` in `options.html`; `options.js` wires either one up by itself (a slider gets its range from its entry, and shows only while the switch it needs is on). The defaults, loading, the sync comparison and the bug report details all come from that list.
- **A new shortcut action** in `shared.js` needs a default key and a cooldown group there, and a way for `hover-target.js` to find it on the page.
- **Two actions on one key:** the order of `SHORTCUT_ACTIONS` decides which one wins, and only `rulebook.js` applies it: `ActionForKey` for key presses (through `KeyGate` in `key-press.js`), `JudgeSettings` for the settings page's rows and `JudgeNewKey` for a key just recorded in `settings-page.js`.
- **`build.ps1`** works out the files that go into the ZIP from `manifest.json` and everything `options.html` loads itself (scripts, stylesheet, images, fonts), so a new file only needs adding where it's loaded. The tests run the build first (`tests/global-setup.js`) and load every extension file from `dist/extension`, so a file the build leaves out breaks them. `tests/package.spec.js` also lists the files the ZIP should hold, so a new one is added there on purpose.
- **The version** lives in `manifest.json`. The newest heading in `CHANGELOG.md` and the version example in the bug report form have to match it; `bump.ps1` changes all three, and the tests fail while the new CHANGELOG section is still empty.
- **The default keys** live in `shared.js`. This README's shortcut table and its "Reset to defaults" line list them too, and so do the bug report form's shortcut choices, such as "Store (Q)". The settings page names the shortcuts rather than keys, so it stays right when you change them.

`tests/package.spec.js` checks these links, so changing one side without the other fails the tests. The one it can't check is how `hover-target.js` finds a new action on the page; that needs its own tests on a mock page from `tests/pages/`, in `tests/hover-target.spec.js`.

## Tests

Three kinds of test, all run by `npm test`:

- **Scripts that never touch a page** (the rulebook, the press decision, the page bridge, the key log, the settings page and the bug report text) run once, in Node. `LoadScripts` and `NodePage` in `tests/helpers.js` load the real scripts into a plain Node context, and `NodePage` gives them an `evaluate` like a browser page's, so a test reads the same either way.
- **The scripts on mock pages**, in Chromium and Firefox: mock SteamDB and Steam store pages (one file per layout in `tests/pages/`) and the settings page. The mock pages use Playwright's pretend clock, so tests skip ahead past the cooldowns instead of waiting for them, and they wait until the scripts have their settings rather than a fixed time. The cooldowns, waits and flash colours the tests use are read from the extension's own scripts.
- **The packaged extension**, loaded into Chromium (`tests/extension.spec.js`). It covers what a stand-in can't: Chrome's permissions for the install step, each key running once, the records in Chrome's own storage, and Q waking a stopped background script. These run on GitHub.

`tests/fixtures/` holds a few parts of real Steam pages, saved while signed in and trimmed to what the extension looks at, with nothing personal left; `tests/real-pages.spec.js` checks the finders against them. `tests/package.spec.js` checks the files themselves: what the ZIP holds, the load order, each script's `// Needs:` line, and that this document and the README agree with the code. GitHub runs all of it, plus Firefox's add-on validator (`web-ext lint`), on every pull request and every push to `main`.
