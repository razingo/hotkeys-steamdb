# How the code fits together

For people working on Popup Hotkeys for SteamDB. The [README](../README.md) is for people using it.

## Files

The extension (everything that goes into the ZIP):

| File | Purpose |
|------|---------|
| `manifest.json` | Extension manifest (Manifest V3, Chrome and Firefox) |
| `shared.js` | The facts about the extension: the shortcut list and default keys, the other settings (`SETTINGS`), how long the cooldowns are, what a stored setting may be (a synced shortcut is rebuilt from its six fields, and keeps its default unless `IsStorableShortcut` says the recorder could have saved it: a short key name, a label you can see, not a modifier alone or a bare Escape, Backspace or Delete; the rulebook refuses a new key by the same check, so nothing saved is thrown away later; `PlainText` is the rule for anything read back into the bug report), the results a press can end as (`KEY_RESULT_KINDS`: who makes each, and which ones collapse into one line in the bug report), the open-store message and which links it may open (https, the Steam store host, no username or port). Most other scripts use it, and `background.js` uses only this |
| `rulebook.js` | Which keys can be used and which the browser keeps for itself on each OS and browser, who wins a shared key, how keys are named, and which action a key press is. The browser's own shortcuts are one hand-written list (`BROWSER_SHORTCUTS`), taken apart once when the script loads; a test checks it's written the same way throughout |
| `store.js` | Everything kept in extension storage: the settings (loading, saving, sync, and a new install's wait for its synced settings) and the last few shortcut presses for bug reports |
| `hover-target.js` | Finds the game under the mouse on steamdb.info and the Steam store, and how each shortcut works there. `content.js` tells it which of the two sites it's on. It would rather find nothing than press the wrong game's button: a button counts only when it sits in the hovered game's own box, never in text people wrote (a description or a review), and a sale tile without Steam's button class falls back to the words on the button, in English or Polish |
| `key-press.js` | Decides whether a key press counts and as which shortcut (not while typing in a text box, say), then what it does: whether Steam is turned on, what's under the mouse, the cooldown, the flash and what's recorded, whether a store tab opens in the background (your setting, carried in the plan), and on steamdb.info whether to wait for a popup that's being redrawn. `PressSession` remembers what a tab needs between presses (when each cooldown last started, whether the last press of each cooldown group is still waiting for its answer, when a popup was last seen, which shortcuts are active for the current settings) and takes a press from the key to carrying it out (`Press`, which hands the plan to `PageBridge.Perform` with the page's own parts from `content.js` and joins the cooldown's start and finish to it), including that wait and a `dropped` record for a press that is dropped during it. A press ignored because the one before it has no answer yet, from Steam or, for Store, from `background.js`, is `steam-busy`; one that is too soon after the last is `cooldown`. Never touches the page, so it's tested with plain objects and a pretend clock |
| `page-bridge.js` | How `content.js` and Steam's page talk: the event names, the answers and the attributes. Decides what an answer from Steam's page or from `background.js` means for a press (what to record, what to flash, how long to wait) and follows each press until it's answered. `Perform` carries out a press plan in order (hold the key, start the cooldown, flash, begin the record, run it, record how it went) and refuses a way of running it doesn't know, before anything is done. `SendEvent` and `OpenStore` are the two ways a press goes out, and `NewPressId` gives each press the id that ties its answer and its record together. The page's own edges (listening for answers, dispatching the event, messaging `background.js`, opening a tab) are handed in by `content.js`. Steam's page and `background.js` answer in different words, but one state machine keeps time for both (`Step` and `StoreStep` only say what an answer means). Never touches the page, so it's tested with plain objects and a pretend clock |
| `content.js` | Runs on steamdb.info and the Steam store: listens for the shortcuts (only keys you pressed, not key events a page fires itself, and typing counts inside a shadow root too), hands each to the press session and carries out what comes back (while your settings can't be read it leaves your keys alone, as before they load, rather than use the defaults, which would bring back a shortcut you turned off), including telling it when the page changes while it waits for SteamDB's redrawn popup. It hands the page's own parts (the key event, the flash, the log, Steam's page, messages, new tabs) to `PageBridge.Perform`, which decides what happens and in what order. The flash is a 3px ring drawn inside the element, solid blue when it worked and dashed amber when nothing was done (so high contrast mode still tells them apart), with a thin dark edge, set as important so a clipping parent or the page's own styles can't hide it (the look is `DecidePress.FLASH` in `key-press.js`). Only the newest copy in a tab handles keys (see Copies in an open tab) |
| `steam-page-click.js` | Runs in the Steam store page's own context and does the clicking for `content.js`. Not on the pages where you sign in or up, pay, look at your cart, add funds or change your account (`exclude_matches` in the manifest, which `background.js` follows too, and the script checks its own address as well). Only the newest copy in a page answers, and only events that carry a press id |
| `background.js` | Opens the store page in a new tab, for Steam game, package and bundle links only. On install, and on updates from 1.11.19 on, adds the content scripts to tabs that were already open (Chrome only; Firefox does it itself). After a fresh install it also notes the install time (so the settings wait for sync) and opens the settings page with a short welcome. Uses only `shared.js` |
| `options.html`, `options.css`, `options.js`, `tabs.js` | Settings page and toolbar popup. `tabs.js` only switches tabs (click, arrow keys, Home and End). Messages show on a line stuck to the bottom of the window, so they're in view in the popup too. The page is dark on purpose, like the Steam client and store it sits next to, so there's no light mode to keep up. Every colour, shadow, font size, spacing step, the knob size and the colour-change time are tokens at the top of options.css, and the switch's size and slide follow the knob token (tests/contrast.node.spec.js checks no colour, font size or spacing is written anywhere else, and that every text colour is readable on what it sits on) |
| `key-recorder.js` | The key recorder: what happens while a shortcut row waits for a new key (reading it off the keyboard, refusing, cancelling, ignoring a key that's still held down, or was already down when recording started) |
| `settings-page.js` | Everything else the settings page decides: the switches and the cooldown slider (including when a moved slider is saved: once it's let go, or 0.4 seconds after the last move), the sync switch and its "which settings to keep?" question, Reset's two clicks (a held key isn't the second), the About tab's buttons, what the status line says and what each shortcut row shows and tells a screen reader. It passes key events to the recorder. When the settings can't be read, it says so and nothing can be changed until they can, so the defaults are never taken for yours. The one way out is a click on "Turn sync off in this browser" (`SettingsStore.useDefaultsHere`), which turns sync off here, uses this browser's own earlier settings or the defaults, and isn't offered when sync is known to be off, and leaves the synced settings alone |
| `diagnostics.js` | The About tab's bug report details, gathered straight from storage, so they say when something couldn't be read. Each shortcut press is explained with its sentence from `KEY_RESULTS`, which lives there because only the bug report uses it. Press times go in to the minute |
| `icons/` | Extension icons (16, 32, 48 and 128 px) |
| `LICENSE` | MIT license |

Around it (not part of the extension):

| File | Purpose |
|------|---------|
| `README.md`, `CHANGELOG.md`, `SECURITY.md` | What the extension does and how to install it, what changed in each version, and how to report a security problem privately |
| `docs/` | This document, and the screenshots for the README. `settings-popup.png` is taken by `npm run readme-image` (`tests/readme-image.spec.js`) |
| `build.ps1` | Builds the ZIP for the browser stores in `dist/`, unpacked in `dist/extension` too, and removes older builds there. The files come from what `manifest.json` and `options.html` load, plus the license |
| `bump.ps1` | Raises the version in `manifest.json`, the bug report form and `CHANGELOG.md`, and stops without changing anything if one of them can't be updated |
| `tests/`, `playwright.config.js`, `package.json`, `package-lock.json`, `jsconfig.json` | Automated tests, the exact versions of the test tools, and the type check's settings |
| `.github/` | The bug report and idea forms (`config.yml` turns off blank issues and links the private security report), two workflows (one runs the tests on every pull request and every push to `main`, the other makes the GitHub release when a version tag is pushed) and `dependabot.yml`, which asks for updates to the actions and the npm tools once a week, grouped and only for versions at least 7 days old |
| `.gitignore`, `.gitattributes`, `.npmrc` | Keep builds and test output out of git, line endings consistent, and `ignore-scripts` on so installing a package never runs its own scripts |

## How the files depend on each other

- **`manifest.json`** loads `shared.js`, `rulebook.js`, `store.js`, `hover-target.js`, `page-bridge.js`, `key-press.js` and `content.js` on both sites, in that order (`rulebook.js` and `store.js` need `shared.js`, `key-press.js` needs the rulebook and `page-bridge.js`, and `content.js` needs them all), and `steam-page-click.js` on the Steam store only, in the page's own context. It also points to `background.js` (Firefox loads `shared.js` before it from the manifest; Chrome's service worker loads `shared.js` itself), `options.html` and the icons.
- **`options.html`** loads `options.css`, then `shared.js`, `rulebook.js`, `store.js`, `key-recorder.js`, `settings-page.js`, `diagnostics.js`, `tabs.js` and `options.js`, in that order. `key-recorder.js` needs the rulebook, `settings-page.js` needs the rulebook and the recorder, `diagnostics.js` needs the rulebook and the store, and `options.js` needs all of them. `options.js` and `tabs.js` look up elements by id in `options.html`, and each setting's switch or slider is marked with `data-setting` and the setting's id in `SETTINGS`. Only the settings page loads `key-recorder.js`, `settings-page.js` and `diagnostics.js`; Steam and SteamDB pages never do.
- **Every script** starts with a `// Needs:` line naming what it takes from the others, since they share names without imports. A package test checks each list is exact.
- **The helper scripts** keep their top-level names as `var`, not `const`. Firefox runs each content script file separately, and `content.js` couldn't see them otherwise. The settings page's scripts do the same. Each shares only a few names and keeps everything else inside: `rulebook.js` the verdicts, key names and platform helpers (a few only for the tests), `store.js` `KeyLog` and `SettingsStore`, `hover-target.js` `FindHoverTarget`, `page-bridge.js` `PageBridge`, `key-press.js` `KeyGate`, `DecidePress` and `PressSession`, `key-recorder.js` `RecordKey` and `RECORDER_START`, `settings-page.js` `SettingsPage` and the views around it, and `diagnostics.js` the bug report's text and sentences. `shared.js` is the exception: it's what they all have in common. A package test has the exact list.
- **`content.js` and `steam-page-click.js`** talk through page events:
  - Five events go to the page, named in `page-bridge.js`: `hotkeys-steamdb:click`, `:toggle-wishlist`, `:toggle-ignore`, `:capsule-wishlist` and `:capsule-ignore`. Every one gets an answer back on the document (not the element, which Steam may have redrawn by then), named after the press so it can only settle that press: `:done:<id>`, or why it couldn't be done (`failed`, `no-menu-button`, `no-option` or `script-error`). `unavailable` is what copies older than 1.11.20 say. The press's id and how long the page may take go along as `data-hotkeys-press` and `data-hotkeys-wait` attributes, removed as soon as the event is sent.
  - `page-bridge.js` decides what each answer means: `content.js` flashes blue or amber, and after a second without one (5 seconds for Steam's own wishlist and ignore functions, which answer when Steam's server does) it flashes amber and records "no-answer". A button is answered at once, and a menu gives up 200 ms sooner, so the page's own answer arrives in time. An answer that still comes late corrects the record.
  - `page-bridge.js` keeps how each action is done in one table (`HOW`, read through `PageBridge.WayOf`): whether `content.js` opens a tab, clicks right there or sends an event, and the event's name. `key-press.js` reads it too, and flashes amber for a combination that isn't in it instead of sending an event nobody listens for.
  - `hover-target.js` decides everything that can be read from the page's markup (for a capsule, it finds the ⋯ button the event goes to), so `steam-page-click.js` only checks what only the page can see, such as Steam's own wishlist functions.
  - A page test sends every event `page-bridge.js` can send to the real `steam-page-click.js` and checks each one is answered, so the two sides can't drift apart.
- **`content.js` and `background.js`** talk through one message, `open-store`, to open a store page in a new tab. `StoreRequest` and `IsStoreRequest` in `shared.js` make and recognise it, and both sides check the link with `IsSteamStoreLink`. `page-bridge.js` decides what its answer means, the same way as for Steam's page: the game flashes once, when the answer comes, blue if a tab opened. If `background.js` says no, or its answer is lost or doesn't come within 5 seconds (the background script can take a while to start after a browser restart), nothing more opens and the game flashes amber; only when sending the message throws does `content.js` open the page itself. The tests run the real `background.js` behind the pretend extension API, see `tests/store-opener.spec.js`.
- **Copies in an open tab**: `background.js` adds the content scripts to tabs that were already open, on install and on updates, so a tab can have two copies. Each copy of `content.js` and `steam-page-click.js` puts its own mark on the page and acts only while the mark is still its own, so the newest wins. A `content.js` left from before an update also checks its extension is still there, since Chrome gives it a place of its own. 1.11.18 and older don't do this, so updates from them leave open tabs alone, and a new `steam-page-click.js` leaves the page to an old one that marked it with true.
- **What Steam's or SteamDB's own scripts can see** of all this: the page events and their answers, the two attributes (a random press id and how long the page may take, nothing that points to you), the flash on the game, and on Steam the mark `steam-page-click.js` puts on the page, which shows the extension is installed. Not your settings, the key log or anything in extension storage, and they can't press a shortcut themselves: `content.js` only takes key presses the browser marks as yours (`isTrusted`).
- **A new effect from `SettingsPage`** needs a branch in `Dispatch` in `options.js`, which throws on an effect it doesn't know. `tests/package-scripts.node.spec.js` checks that the two lists are the same.
- **A new setting** is one line in `SETTINGS` in `shared.js`, a switch or a slider with `data-setting` in `options.html`, and a line in the README's Settings list under the name the page gives it. `options.js` wires the control up by itself. A slider sits in a `.slider-setting` box with an `<output>`, gets its range from its entry, and shows only while the switch it needs is on. The defaults, loading, the sync comparison and the bug report details all come from that list. What the setting does is read where it matters: `PressSession` in `key-press.js` hands it to `DecidePress`. Two tests write out every setting and need the new one: `tests/diagnostics.node.spec.js` and `tests/settings-page.node.spec.js`.
- **A new shortcut action** is one entry in `SHORTCUT_ACTIONS` in `shared.js`, with its `defaultKey` and cooldown group (the default settings are built from the list), a way for `hover-target.js` to find it on the page, and the places under "Everything one action touches" below. A slider that sets a cooldown group's length says so with `cooldownGroup`, and `CooldownsOf` picks it up.
- **Two actions on one key:** the order of `SHORTCUT_ACTIONS` decides which one wins, and only `rulebook.js` applies it: `ActionForKey` for key presses (through `KeyGate` in `key-press.js`), `JudgeSettings` for the settings page's rows and `JudgeNewKey` for a key just recorded in `key-recorder.js`.
- **`build.ps1`** works out the files that go into the ZIP from `manifest.json` and everything `options.html` loads itself (scripts, stylesheet, images, fonts), so a new file only needs adding where it's loaded. The same files always give the same ZIP, byte for byte, when the same PowerShell and .NET zip them (the workflows run on one pinned runner image for that reason, and a test checks that every job uses the same one); on another machine the ZIP can differ in a byte without any file differing. The release counts on this: it builds again and checks the SHA-256 against the tested ZIP before signing. The tests run the build first (`tests/global-setup.js`, which also takes a lock in `dist/` so a second test run in the same folder stops at once instead of deleting the first run's build) and load every extension file from `dist/extension`, so a file the build leaves out breaks them. `tests/package-build.node.spec.js` also lists the files the ZIP should hold, so a new one is added there on purpose.
- **The version** lives in `manifest.json`. The newest heading in `CHANGELOG.md` and the version example in the bug report form have to match it; `bump.ps1` changes all three, and the tests fail while the new CHANGELOG section is still empty.
- **The default keys** live in `shared.js`, as each action's `defaultKey`. The README's shortcut table and its "Reset to defaults" line list them too, and so do the description in `manifest.json` and the bug report form's shortcut choices, such as "Store (Q)". Tests check those. The rest of the README names the keys in its sentences and pictures, and no test checks that. The settings page names the shortcuts rather than keys, so it stays right when you change them.
- **A new result a press can end as** is an entry in `KEY_RESULT_KINDS` in `shared.js` (who makes it, and whether repeats collapse into one record), a sentence in `KEY_RESULTS` in `diagnostics.js`, and the name in the list of whoever makes it (`DecidePress.RESULTS` in `key-press.js`, or `PageBridge.RESULTS` in `page-bridge.js`).
- **A new kind of Steam page** is a finder in `hover-target.js`, in its place in `STEAM_LAYOUTS` (the first that finds something wins; the numbered list at the top explains the order). It names its `layout`, which the bug report shows, and uses a way of pressing that `page-bridge.js` knows (`HOW`), plus a handler in `steam-page-click.js` if it needs one. Add the Steam ids and classes it looks for to `LOOKED_FOR` in `tests/package-scripts.node.spec.js`, and to `NOT_SAVED_YET` there while no saved page has them. It gets a mock page in `tests/pages/` and tests in `tests/hover-target.spec.js`, a saved real page in `tests/fixtures/` when there's one to save, and a line in the bug report form's "Where did it happen?".
- **Everything one action touches**, for a new one or a renamed one:
  - its entry in `SHORTCUT_ACTIONS` (name, description, default key, cooldown group)
  - how `hover-target.js` finds its button on each kind of page
  - the ways it's pressed, in `HOW` in `page-bridge.js`: `page-click` takes any action, `toggle` and `capsule` need an event for it, and a handler in `steam-page-click.js`
  - the key in the description in `manifest.json`, 132 characters at most
  - the About tab's first paragraph in `options.html`
  - the README's opening, shortcut table and "Reset to defaults" line, and its picture (`npm run readme-image`)
  - the bug report form's shortcut choices
  - the "not-here" sentence in `KEY_RESULTS` if some pages don't have it
  - the tests that write out every action: `tests/diagnostics.node.spec.js` and `tests/rulebook.node.spec.js`

Where each message lives:

| Message | Named in | Sent by | Answered or read by |
|---------|----------|---------|---------------------|
| The five page events, and the answers `hotkeys-steamdb:<answer>:<id>` (`done`, `unavailable`, `failed`, `no-menu-button`, `no-option` or `script-error`) | `page-bridge.js` | `content.js`, through `PageBridge.SendEvent` | `steam-page-click.js` |
| `open-store` | `shared.js` (`StoreRequest`) | `content.js`, through `PageBridge.OpenStore` | `background.js`, with `{ success }` |
| `settings`, `syncSettings` and `syncWaitSince` in extension storage | `store.js` (`SettingsStore`) | the settings page (`settings`, `syncSettings`) and `background.js` on install (`syncWaitSince`) | `SettingsStore.watch` in `content.js` and `options.js`, and `SettingsStore.read` in `diagnostics.js` |
| `recentKeys` in extension storage | `store.js` (`KeyLog`) | `content.js`, one record per press. The About tab's **Clear the shortcut presses** deletes them | `diagnostics.js`, for the bug report |

`tests/package-scripts.node.spec.js` checks that the scripts' lists and names agree, and `tests/steam-store.spec.js` sends every page event to the real page script and checks each gets an answer, so changing one side without the other fails the tests. The one it can't check is how `hover-target.js` finds a new action on the page; that needs its own tests on a mock page from `tests/pages/`, in `tests/hover-target.spec.js`.

## Tests

Three kinds of test, all run by `npm test`:

- **Scripts that never touch a page** (the rulebook, the press decision, the page bridge, the key recorder, the key log, the settings store, the settings page and the bug report text, what `background.js` does on install and update, `bump.ps1`, and the package checks) run once, in Node, as their own Playwright project (`node` in `playwright.config.js`), with no browser. Any file named `*.node.spec.js` is in that project, and every other spec runs in Chromium and Firefox (`tests/extension.spec.js` in a project of its own, `chromium-extension`, since Playwright can only load an extension into Chromium, so nothing is skipped in Firefox). `LoadScripts` and `NodePage` (from `tests/lib/sandbox.js`, which `tests/helpers.js` re-exports with the rest of `tests/lib/`) load the real scripts into a plain Node context, and `NodePage` gives them an `evaluate` like a browser page's, so a test reads the same either way. The pretend extension API (`tests/fake-extension-api.js`) runs there too, so the settings store is tested with pretend storage and no browser. They are `rulebook`, `key-press`, `page-bridge`, `key-recorder`, `key-log`, `settings-store`, `settings-page`, `diagnostics`, `background`, `bump`, `build`, `contrast`, `run-lock` and the three `package-` specs, each `tests/<name>.node.spec.js`; `tests/package-docs.node.spec.js` checks this list against the folder.
- **The scripts on mock pages**, in Chromium and Firefox: mock SteamDB and Steam store pages (one file per layout in `tests/pages/`) and the settings page. The mock pages use Playwright's pretend clock, so tests skip ahead past the cooldowns instead of waiting for them, and they wait until the scripts have their settings rather than a fixed time. The cooldowns, waits and flash colours the tests use are read from the extension's own scripts.
- **The packaged extension**, loaded into Chromium (`tests/extension.spec.js`). It covers what a stand-in can't: Chrome's permissions for the install step, each key running once, the records in Chrome's own storage, and Q waking a stopped background script.

`tests/fixtures/` holds a few parts of real Steam pages, saved while signed in and trimmed to what the extension looks at, with nothing personal left; `tests/real-pages.spec.js` checks the finders against them. The package checks are `tests/package-build.node.spec.js` (what the ZIP holds, the version and the changelog), `tests/package-scripts.node.spec.js` (the load order and the names the scripts share), `tests/package-docs.node.spec.js` (this document, the README and the issue forms against the code) and `tests/contrast.node.spec.js` (every text colour is readable on what it sits on, and colours, font sizes and spacing come only from the tokens). Together they check the files themselves: what the ZIP holds, the load order, each script's `// Needs:` line, which names each script shares (it runs them and looks at what they added to the global space, so a name that leaks by accident fails), and that this document and the README agree with the code. GitHub runs all of it, plus Firefox's add-on validator (`web-ext lint`), on every pull request and every push to `main`. The workflows pin each action to a commit (a test checks it), and `.github/dependabot.yml` asks for updates to those and to the npm tools once a week, grouped, and only for versions at least 7 days old (`cooldown`). .npmrc sets `ignore-scripts`, so installing never runs a package's own scripts, here or on a runner.

## How it finds things on the pages

SteamDB draws the popup itself, so the extension finds it from the Store button, which is a link to the game's page on the Steam store (so a translated SteamDB works) or a button called Store, together with "Click to view screenshots" or all three of the Wishlist, Follow and Ignore buttons, rather than by the site's internal class names. When a shortcut is pressed while the popup is visible, Wishlist, Follow and Ignore click the matching button, exactly as a mouse click would. Store opens its button's link in a new tab through `background.js`, so your background tab setting counts (a Store button without a link is clicked). A key whose button isn't in the popup (Wishlist, Follow or Ignore without the SteamDB extension, say) still reaches the page, but the popup's Store button flashes amber so you know it was heard.

On the Steam store:

- On game pages, it finds the Wishlist, Follow and Ignore buttons in the box under the game's header by Steam's own ids and classes, so it works in any language Steam is set to, and presses whichever version is shown (e.g. "Follow" or "Following"). <kbd>T</kbd> presses "Played on Another Platform" in Steam's Ignore menu without opening it.
- In store lists and recommendation boxes, it uses the game under the mouse and calls the same functions Steam's own options menu uses (`GDynamicStore`), so <kbd>W</kbd> and <kbd>R</kbd> add or remove depending on whether the game is already on your wishlist or ignored.
  - The press waits up to 5 seconds for Steam's own answer (`STEAM_ANSWER_MS`, longer than the 1 second a button or capsule menu gets) and flashes blue only once Steam's server has taken the request.
  - Steam runs its success function on any 2xx answer and its failure function when the request fails, and has no timeout, so the answer can also never come: amber, `no-answer`, and a late success still corrects the record. A failed request is `steam-failed`.
  - The "ON WISHLIST" and "IGNORED" badges are redrawn straight away, like with Steam's own menu, and again once Steam confirms the change.
- On Steam's newer capsules, it clicks the ⋯ button Steam shows while the mouse is over the capsule, then picks the option from its menu by its text, in English or Polish.
- On sale pages, it presses the wishlist button Steam shows on the tile under the mouse, found by Steam's class for it.

Links to games, even with an "ON WISHLIST" badge, never count as buttons. The clicks happen through `steam-page-click.js`, which runs in the Steam page's own context: Steam's Wishlist button is a `javascript:` link, and browsers don't run those when an extension clicks them.

If SteamDB or Steam change those names or that text, the shortcuts can stop working. On Steam in a language other than English or Polish, <kbd>W</kbd> on capsules and the older boxes' own buttons don't work yet, and <kbd>R</kbd> on capsules may not; game pages, store lists and sale pages do. The words come from one table in `hover-target.js`, and a test checks the page script's menu patterns against it. Please [open an issue](https://github.com/razingo/hotkeys-steamdb/issues) if that happens.

## Development

The extension itself has no dependencies. The tests need [Node.js](https://nodejs.org/) 24 or newer (`engines` in `package.json`, which GitHub's workflows read too), and PowerShell to build the extension first: Windows PowerShell, which comes with Windows, or [PowerShell 7](https://learn.microsoft.com/powershell/scripting/install/installing-powershell) (`pwsh`) on Mac and Linux.

```powershell
npm ci
npx playwright install chromium firefox
npm test
```

On Linux, `npx playwright install --with-deps chromium firefox` also installs the system libraries the browsers need, as GitHub does.

Running one test file, or one test by part of its name:

```powershell
npx playwright test tests/rulebook.node.spec.js
npx playwright test tests/steam-store.spec.js --project=chromium -g "flashes amber"
```

### Debugging

- **In Chrome:** open `chrome://extensions`, turn on Developer mode, and **Load unpacked** the `dist/extension` folder. The scripts on a page log to that page's console, each line starting with `[Popup Hotkeys for SteamDB]`; most are debug lines, so show the Verbose level. The background script has its own console behind the **service worker** link on the extension's card.
- **In Firefox:** open `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on** and pick `dist/extension/manifest.json`. **Inspect** opens the background script's console.
- **The settings popup:** right-click inside it and choose Inspect.
- **A failing test:** `npx playwright test <file> --headed` shows the browser, and `--debug` steps through it. A failed test keeps a trace in `test-results/`; `npx playwright show-trace <its trace.zip>` replays it.

The tests build the extension first, with `build.ps1`, so they always check what would ship. To build it yourself and run Firefox's add-on validator on it, as GitHub does:

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
npm run lint
```

On Mac and Linux, write `pwsh -File build.ps1` instead, and the same for `bump.ps1`.

`shared.js`, `store.js`, `rulebook.js`, `hover-target.js`, `key-press.js`, `page-bridge.js` and `content.js` start with `// @ts-check`, so an editor that understands it (VS Code does, through `jsconfig.json`) flags a wrong type as you write. `npm run typecheck` checks them the same way, and so does GitHub before the tests. The `Settings` type is worked out from `SETTINGS`, so a new setting is in it without writing it twice, and the press plan that `key-press.js` makes and `page-bridge.js` carries out is a typedef too (`PressPlan`). `steam-page-click.js` is left unchecked on purpose: it runs in Steam's own page context and shares no names with the others, only DOM events. The other scripts (`background.js`, `diagnostics.js`, `key-recorder.js`, `options.js`, `settings-page.js`, `tabs.js`) can start with the same line once they pass.

The picture of the settings popup in the README is taken by a test, so after changing how the page looks, `npm run readme-image` takes it again (`docs/settings-popup.png`). A normal `npm test` leaves it alone.

### Making a release

`main` is protected by a ruleset: no direct pushes, force pushes or deletes, and the `test` check has to pass, so every change goes in through a pull request.

1. On a branch, raise the version (`patch` for fixes, `minor` for something new):

   ```powershell
   powershell -ExecutionPolicy Bypass -File bump.ps1 patch
   ```

2. Fill in the new CHANGELOG section. The tests fail while it's empty.
3. Open a pull request, and merge it once the `test` check passes.
4. Push a tag for the merged commit on `main`, with the version you just merged:

   ```powershell
   git fetch origin; git tag v<version> origin/main; git push origin v<version>
   ```

5. Watch the release run. It ends with the release published, and its summary shows the ZIP's SHA-256.

The tag starts `.github/workflows/release.yml`, which does this in order:

1. It checks the tag matches `manifest.json` and the newest CHANGELOG heading and is on `main`.
2. It runs the tests, by calling `.github/workflows/tests.yml`, the same workflow every pull request runs.
3. It builds the ZIP again from a clean checkout and checks its SHA-256 matches the ZIP the tests ran against.
4. It signs a build record for it (a GitHub attestation).
5. It publishes the GitHub release with that ZIP and the CHANGELOG section as notes.

The build is reproducible (sorted entries, fixed times and permissions, checked by `tests/build.node.spec.js`), so what people download from Releases is the ZIP the tests ran against, byte for byte (built on the same pinned image, which is why a ZIP you build yourself on Windows can differ in its SHA-256 while holding the same files).

What keeps the workflows safe:

- Neither workflow keeps the checkout's token after the checkout.
- The test job installs with `--ignore-scripts`, so a package can't run code on the runner when it installs, then checks every package's registry signature (`npm audit signatures`).
- The jobs that can write set up Node without a cache, since a cache is shared with runs that can't.
- Only the release job has write rights (`contents`, plus the two attestation ones).

A tag is the one thing that starts a release, so the repository's settings should protect `v*` tags (a tag ruleset that blocks moving or deleting them, like the one on `main`). That lives on GitHub, not in the code, so nothing here can check it.
