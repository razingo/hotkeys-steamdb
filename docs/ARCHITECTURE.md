# How the code fits together

For people working on Popup Hotkeys for SteamDB. The [README](../README.md) is for people using it.

## Files

The extension (everything that goes into the ZIP):

| File | Purpose |
|------|---------|
| `manifest.json` | Extension manifest (Manifest V3, Chrome and Firefox) |
| `shared.js` | The facts about the extension: the shortcut list and default keys, the other settings (`SETTINGS`), how long the cooldowns are, what a stored setting may be (a synced shortcut is rebuilt from its six fields, and one with a very long key name or label keeps its default), the results a press can end as (`KEY_RESULT_KINDS`: who makes each, and which ones collapse into one line in the bug report), the open-store message and which links it may open (https, the Steam store host, no username or port). Most other scripts use it, and `background.js` uses only this |
| `rulebook.js` | Which keys can be used and which the browser keeps for itself on each OS and browser, who wins a shared key, how keys are named, and which action a key press is |
| `store.js` | Everything kept in extension storage: the settings (loading, saving, sync) and the last few shortcut presses for bug reports |
| `hover-target.js` | Finds the game under the mouse on steamdb.info and the Steam store, and how each shortcut works there. `content.js` tells it which of the two sites it's on |
| `key-press.js` | Decides whether a key press counts and as which shortcut (not while typing in a text box, say), then what it does: whether Steam is turned on, what's under the mouse, the cooldown, the flash and what's recorded, and on steamdb.info whether to wait for a popup that's being redrawn. `PressSession` remembers what a tab needs between presses (when each cooldown last started, when a popup was last seen, which shortcuts are active for the current settings) and takes a press from the key to the plan to carry out (`Press`), including that wait. Never touches the page, so it's tested with plain objects and a pretend clock |
| `page-bridge.js` | How `content.js` and Steam's page talk: the event names, the answers and the attributes. Decides what an answer from Steam's page or from `background.js` means for a press (what to record, what to flash, how long to wait) and follows each press until it's answered. `Perform` carries out a press plan in order (hold the key, start the cooldown, flash, begin the record, run it, record how it went) and refuses a way of running it doesn't know, before anything is done. `SendEvent` and `OpenStore` are the two ways a press goes out. The page's own edges (listening for answers, dispatching the event, messaging `background.js`, opening a tab) are handed in by `content.js`. Steam's page and `background.js` answer in different words, but one state machine keeps time for both (`Step` and `StoreStep` only say what an answer means). Never touches the page, so it's tested with plain objects and a pretend clock |
| `content.js` | Runs on steamdb.info and the Steam store: listens for the shortcuts (only keys you pressed, not key events a page fires itself), hands each to the press session and carries out what comes back, including telling it when the page changes while it waits for SteamDB's redrawn popup. It hands the page's own parts (the key event, the flash, the log, Steam's page, messages, new tabs) to `PageBridge.Perform`, which decides what happens and in what order |
| `steam-page-click.js` | Runs in the Steam store page's own context and does the clicking for `content.js` |
| `background.js` | Opens the store page in a new tab, for Steam store links only, and after a fresh install adds the content scripts to tabs that were already open (Chrome only; Firefox does it itself) and opens the settings page with a short welcome. Uses only `shared.js` |
| `options.html`, `options.css`, `options.js`, `tabs.js` | Settings page and toolbar popup. `tabs.js` only switches tabs (click, arrow keys, Home and End). Messages show on a line stuck to the bottom of the window, so they're in view in the popup too. Every colour, shadow, font size, the knob size and the colour-change time are tokens at the top of options.css, and the switch's size and slide follow the knob token (tests/contrast.node.spec.js checks no colour or font size is written anywhere else, and that every text colour is readable on what it sits on) |
| `key-recorder.js` | The key recorder: what happens while a shortcut row waits for a new key (reading it off the keyboard, refusing, cancelling, ignoring a key that's still held down) |
| `settings-page.js` | Everything else the settings page decides: the switches and the cooldown slider (including when a moved slider is saved: once it's let go, or 0.4 seconds after the last move), the sync switch and its "which settings to keep?" question, Reset's two clicks, the About tab's buttons, what the status line says and what each shortcut row shows and tells a screen reader. It passes key events to the recorder. When the settings can't be read, it says so and nothing can be changed until they can, so the defaults are never taken for yours |
| `diagnostics.js` | The About tab's bug report details, gathered straight from storage, so they say when something couldn't be read. Each shortcut press is explained with its sentence from `KEY_RESULTS`, which lives there because only the bug report uses it |
| `icons/` | Extension icons (16, 32, 48 and 128 px) |
| `LICENSE` | MIT license |

Around it (not part of the extension):

| File | Purpose |
|------|---------|
| `README.md`, `CHANGELOG.md` | What the extension does and how to install it, and what changed in each version |
| `docs/` | Screenshots for this README. `settings-popup.png` is taken by `npm run readme-image` (`tests/readme-image.spec.js`) |
| `build.ps1` | Builds the ZIP for the browser stores in `dist/`, unpacked in `dist/extension` too, and removes older builds there. The files come from what `manifest.json` and `options.html` load, plus the license |
| `bump.ps1` | Raises the version in `manifest.json`, the bug report form and `CHANGELOG.md`, and stops without changing anything if one of them can't be updated |
| `tests/`, `playwright.config.js`, `package.json`, `package-lock.json` | Automated tests and the exact versions of the test tools |
| `.github/` | The bug report and idea forms, and two workflows: one runs the tests on every pull request and every push to `main`, the other makes the GitHub release when a version tag is pushed |
| `.gitignore`, `.gitattributes` | Keep builds and test output out of git, and line endings consistent |

## How the files depend on each other

- **`manifest.json`** loads `shared.js`, `rulebook.js`, `store.js`, `hover-target.js`, `page-bridge.js`, `key-press.js` and `content.js` on both sites, in that order (`rulebook.js` and `store.js` need `shared.js`, `key-press.js` needs the rulebook and `page-bridge.js`, and `content.js` needs them all), and `steam-page-click.js` on the Steam store only, in the page's own context. It also points to `background.js` (Firefox loads `shared.js` before it from the manifest; Chrome's service worker loads `shared.js` itself), `options.html` and the icons.
- **`options.html`** loads `options.css`, then `shared.js`, `rulebook.js`, `store.js`, `key-recorder.js`, `settings-page.js`, `diagnostics.js`, `tabs.js` and `options.js`, in that order. `key-recorder.js` needs the rulebook, `settings-page.js` needs the rulebook and the recorder, `diagnostics.js` needs the rulebook and the store, and `options.js` needs all of them. `options.js` and `tabs.js` look up elements by id in `options.html`, and each setting's switch or slider is marked with `data-setting` and the setting's id in `SETTINGS`. Only the settings page loads `key-recorder.js`, `settings-page.js` and `diagnostics.js`; Steam and SteamDB pages never do.
- **Every script** starts with a `// Needs:` line naming what it takes from the others, since they share names without imports. A package test checks each list is exact.
- **The helper scripts** keep their top-level names as `var`, not `const`, because Firefox runs each content script file separately and `content.js` couldn't see them otherwise. `rulebook.js`, `store.js`, `hover-target.js`, `page-bridge.js`, `key-press.js`, `key-recorder.js` and `settings-page.js` share only a few names each (the rulebook's verdicts, key names and platform helpers (a few only for the tests), `KeyLog` and `SettingsStore`, `FindHoverTarget`, `PageBridge`, and `KeyGate`, `DecidePress` and `PressSession`) and keep everything else inside.
- **`content.js` and `steam-page-click.js`** talk through page events. Five go to the page, named in `page-bridge.js`: `hotkeys-steamdb:click`, `:toggle-wishlist`, `:toggle-ignore`, `:capsule-wishlist` and `:capsule-ignore`. Every one gets an answer back on the same element, named after the press so it can only settle that press: `:done:<id>`, or `:unavailable:<id>` when the page couldn't do it. The press's id and how long the page may take go along as `data-hotkeys-press` and `data-hotkeys-wait` attributes, removed as soon as the event is sent. `page-bridge.js` decides what each answer means: `content.js` flashes blue or amber, and after a second without one it flashes amber and records "no-answer", because nothing was listening (an old tab after an update, say). The page gives up 200 ms sooner, so its own answer always arrives in time, and an answer that still comes late corrects the record. `page-bridge.js` keeps how each action is done in one table (`HOW`, read through `PageBridge.WayOf`): whether `content.js` opens a tab, clicks right there or sends an event, and the event's name. `key-press.js` reads it too, and flashes amber for a combination that isn't in it instead of sending an event nobody listens for. `hover-target.js` decides everything that can be read from the page's markup (for a capsule, it finds the ⋯ button the event goes to), so `steam-page-click.js` only checks what only the page can see, such as Steam's own wishlist functions. A page test sends every event `page-bridge.js` can send to the real `steam-page-click.js` and checks each one is answered, so the two sides can't drift apart.
- **`content.js` and `background.js`** talk through one message, `open-store`, to open a store page in a new tab. `StoreRequest` and `IsStoreRequest` in `shared.js` make and recognise it, and both sides check the link with `IsSteamStoreLink`. `page-bridge.js` decides what its answer means, the same way as for Steam's page: the game flashes once, when the answer comes, blue if a tab opened. If `background.js` says no, or its answer is lost or doesn't come within a second, nothing more opens and the game flashes amber; only when the extension can't be reached at all (a tab left open during an update) does `content.js` open the page itself. The tests run the real `background.js` behind the pretend extension API, see `tests/store-opener.spec.js`.
- **A new effect from `SettingsPage`** needs a branch in `Dispatch` in `options.js`, which throws on an effect it doesn't know. `tests/package-scripts.node.spec.js` checks that the two lists are the same.
- **A new setting** is one line in `SETTINGS` in `shared.js` plus a switch or a slider with `data-setting` in `options.html`; `options.js` wires either one up by itself (a slider gets its range from its entry, and shows only while the switch it needs is on). The defaults, loading, the sync comparison and the bug report details all come from that list.
- **A new shortcut action** is one entry in `SHORTCUT_ACTIONS` in `shared.js`, with its `defaultKey` and cooldown group (the default settings are built from the list), plus a way for `hover-target.js` to find it on the page.
- **Two actions on one key:** the order of `SHORTCUT_ACTIONS` decides which one wins, and only `rulebook.js` applies it: `ActionForKey` for key presses (through `KeyGate` in `key-press.js`), `JudgeSettings` for the settings page's rows and `JudgeNewKey` for a key just recorded in `settings-page.js`.
- **`build.ps1`** works out the files that go into the ZIP from `manifest.json` and everything `options.html` loads itself (scripts, stylesheet, images, fonts), so a new file only needs adding where it's loaded. The same files always give the same ZIP, byte for byte. The tests run the build first (`tests/global-setup.js`) and load every extension file from `dist/extension`, so a file the build leaves out breaks them. `tests/package-build.node.spec.js` also lists the files the ZIP should hold, so a new one is added there on purpose.
- **The version** lives in `manifest.json`. The newest heading in `CHANGELOG.md` and the version example in the bug report form have to match it; `bump.ps1` changes all three, and the tests fail while the new CHANGELOG section is still empty.
- **The default keys** live in `shared.js`, as each action's `defaultKey`. The README's shortcut table and its "Reset to defaults" line list them too, and so do the bug report form's shortcut choices, such as "Store (Q)". The settings page names the shortcuts rather than keys, so it stays right when you change them.

`tests/package-scripts.node.spec.js` checks these links, so changing one side without the other fails the tests. The one it can't check is how `hover-target.js` finds a new action on the page; that needs its own tests on a mock page from `tests/pages/`, in `tests/hover-target.spec.js`.

## Tests

Three kinds of test, all run by `npm test`:

- **Scripts that never touch a page** (the rulebook, the press decision, the page bridge, the key recorder, the key log, the settings store, the settings page and the bug report text, `bump.ps1`, and the package checks) run once, in Node, as their own Playwright project (`node` in `playwright.config.js`), with no browser. Any file named `*.node.spec.js` is in that project, and every other spec runs in Chromium and Firefox (`tests/extension.spec.js` in Chromium only). `LoadScripts` and `NodePage` (from `tests/lib/sandbox.js`, which `tests/helpers.js` re-exports with the rest of `tests/lib/`) load the real scripts into a plain Node context, and `NodePage` gives them an `evaluate` like a browser page's, so a test reads the same either way. The pretend extension API (`tests/fake-extension-api.js`) runs there too, so the settings store is tested with pretend storage and no browser. They are `rulebook`, `key-press`, `page-bridge`, `key-recorder`, `key-log`, `settings-store`, `settings-page`, `diagnostics`, `bump`, `build`, `contrast` and the three `package-` specs, each `tests/<name>.node.spec.js`; `tests/package-docs.node.spec.js` checks this list against the folder.
- **The scripts on mock pages**, in Chromium and Firefox: mock SteamDB and Steam store pages (one file per layout in `tests/pages/`) and the settings page. The mock pages use Playwright's pretend clock, so tests skip ahead past the cooldowns instead of waiting for them, and they wait until the scripts have their settings rather than a fixed time. The cooldowns, waits and flash colours the tests use are read from the extension's own scripts.
- **The packaged extension**, loaded into Chromium (`tests/extension.spec.js`). It covers what a stand-in can't: Chrome's permissions for the install step, each key running once, the records in Chrome's own storage, and Q waking a stopped background script. These run on GitHub.

`tests/fixtures/` holds a few parts of real Steam pages, saved while signed in and trimmed to what the extension looks at, with nothing personal left; `tests/real-pages.spec.js` checks the finders against them. The package checks are `tests/package-build.node.spec.js` (what the ZIP holds, the version and the changelog), `tests/package-scripts.node.spec.js` (the load order and the names the scripts share), `tests/package-docs.node.spec.js` (this document, the README and the issue forms against the code) and `tests/contrast.node.spec.js` (button colours). Together they check the files themselves: what the ZIP holds, the load order, each script's `// Needs:` line, which names each script shares (it runs them and looks at what they added to the global space, so a name that leaks by accident fails), and that this document and the README agree with the code. GitHub runs all of it, plus Firefox's add-on validator (`web-ext lint`), on every pull request and every push to `main`. The workflows pin each action to a commit (a test checks it), and `.github/dependabot.yml` asks for updates to those and to the npm tools once a week, grouped.

## How it finds things on the pages

SteamDB draws the popup itself, so the extension finds it by its visible text (the Store button and "Click to view screenshots", or all four button labels) rather than by the site's internal class names. When a shortcut is pressed while the popup is visible, it clicks the matching button, exactly as a mouse click would. A key whose button isn't in the popup (Wishlist, Follow or Ignore without the SteamDB extension, say) still reaches the page, but the popup's Store button flashes amber so you know it was heard.

On Steam store game pages, it finds the Wishlist, Follow and Ignore buttons in the box under the game's header by Steam's own ids and classes, so it works in any language Steam is set to, and presses whichever version is shown (e.g. "Follow" or "Following"). <kbd>T</kbd> presses "Played on Another Platform" in Steam's Ignore menu without opening it. In store lists and recommendation boxes, it uses the game under the mouse and calls the same functions Steam's own options menu uses (`GDynamicStore`), so <kbd>W</kbd> and <kbd>R</kbd> add or remove depending on whether the game is already on your wishlist or ignored. The "ON WISHLIST" and "IGNORED" badges are redrawn straight away, like with Steam's own menu, and again once Steam confirms the change. On Steam's newer capsules, it clicks the ⋯ button Steam shows while the mouse is over the capsule, then picks the option from its menu by its text, in English or Polish. On sale pages, it presses the wishlist button Steam shows on the tile under the mouse, found by Steam's class for it. Links to games, even with an "ON WISHLIST" badge, never count as buttons. The clicks happen through `steam-page-click.js`, which runs in the Steam page's own context: Steam's Wishlist button is a `javascript:` link, and browsers don't run those when an extension clicks them.

If SteamDB or Steam change those names or that text, the shortcuts can stop working. On Steam in a language other than English or Polish, <kbd>W</kbd> and <kbd>R</kbd> on capsules and the older boxes' own buttons don't work yet; game pages, store lists and sale pages do. Please [open an issue](https://github.com/razingo/hotkeys-steamdb/issues) if that happens.

## Development

The extension itself has no dependencies. The tests need [Node.js](https://nodejs.org/) 20 or newer, and PowerShell to build the extension first: Windows PowerShell, which comes with Windows, or [PowerShell 7](https://learn.microsoft.com/powershell/scripting/install/installing-powershell) (`pwsh`) on Mac and Linux.

```powershell
npm install
npx playwright install chromium firefox
npm test
```

The tests build the extension first, with `build.ps1`, so they always check what would ship. To build it yourself and run Firefox's add-on validator on it, as GitHub does:

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
npm run lint
```

The picture of the settings popup in the README is taken by a test, so after changing how the page looks, `npm run readme-image` takes it again (`docs/settings-popup.png`). A normal `npm test` leaves it alone.

To make a release: raise the version (`patch` for fixes, `minor` for something new), fill in the new CHANGELOG section, and merge that through a pull request. Then push a tag for the merged commit on `main`:

```powershell
powershell -ExecutionPolicy Bypass -File bump.ps1 patch
```

```powershell
$version = ( Get-Content manifest.json | ConvertFrom-Json ).version; git tag "v$version"; git push origin "v$version"
```

The tag starts `.github/workflows/release.yml`. It checks the tag matches `manifest.json` and the newest CHANGELOG heading and is on `main`, runs the tests (by calling `.github/workflows/tests.yml`, the same workflow every pull request runs), builds the ZIP, signs a build record for it (a GitHub attestation) and publishes the GitHub release with that ZIP and the CHANGELOG section as notes. The build is reproducible (sorted entries, fixed times and permissions, checked by `tests/build.node.spec.js`), so what people download from Releases is the ZIP the tests ran against, byte for byte. Neither workflow keeps the checkout's token after the checkout, and the test job installs with `--ignore-scripts`, so a package can't run code on the runner when it installs. Only the release job has write rights (`contents`, plus the two attestation ones).
