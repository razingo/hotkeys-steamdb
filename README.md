# Popup Hotkeys for SteamDB

A browser extension that adds keyboard shortcuts to the **Store**, **Wishlist**, **Follow** and **Ignore** buttons in the game popup on [steamdb.info](https://steamdb.info/).

Hover over a game, press a key, done. No more moving the mouse into the popup and overshooting it so it disappears.

It also works on the Steam store: on game pages, <kbd>W</kbd>, <kbd>E</kbd>, <kbd>R</kbd> and <kbd>T</kbd> press Steam's own Wishlist, Follow and Ignore buttons (<kbd>T</kbd> ignores a game as played elsewhere, on another platform), and almost everywhere else on the store (the front page, store lists, recommendations, sale pages such as Specials) you can hover over a game and press <kbd>Q</kbd>, <kbd>W</kbd> or <kbd>R</kbd>. It does nothing on any other site.

[![Tests](https://github.com/razingo/hotkeys-steamdb/actions/workflows/tests.yml/badge.svg)](https://github.com/razingo/hotkeys-steamdb/actions/workflows/tests.yml) [![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/razingo)

| With the [SteamDB extension](https://github.com/SteamDatabase/BrowserExtension) and a linked Steam account | Without them |
|:---:|:---:|
| <img src="docs/popup-with-steamdb-extension.png" alt="SteamDB game popup with Store, Wishlist, Follow and Ignore buttons" width="280"> | <img src="docs/popup-without-steamdb-extension.png" alt="SteamDB game popup with only a Store button" width="280"> |
| <kbd>Q</kbd> <kbd>W</kbd> <kbd>E</kbd> <kbd>R</kbd> all work | Only <kbd>Q</kbd> works |

> [!NOTE]
> This is an independent, unofficial project. It is **not affiliated with, endorsed by or sponsored by Steam, Valve Corporation or SteamDB.**

## Shortcuts

| Default key | Action |
|-------------|--------|
| <kbd>Q</kbd> | Open the game's Steam store page (in a background tab by default) |
| <kbd>W</kbd> | Add to or remove from your wishlist |
| <kbd>E</kbd> | Follow or unfollow |
| <kbd>R</kbd> | Ignore or unignore |
| <kbd>T</kbd> | Steam store game pages only: ignore as **Played on Another Platform** (the second option in Steam's Ignore menu) |

- On steamdb.info, shortcuts work while a game popup is open.
- On a Steam store game page, <kbd>W</kbd>, <kbd>E</kbd>, <kbd>R</kbd> and <kbd>T</kbd> work whenever Steam shows its Wishlist, Follow and Ignore buttons, which is when you're signed in to Steam. <kbd>Q</kbd> does nothing there, since you're already on the store page.
- In Steam store lists, such as the tabs on the front page or search results, hover over a game and press <kbd>Q</kbd> to open its page, <kbd>W</kbd> to add it to or remove it from your wishlist, or <kbd>R</kbd> to ignore or unignore it.
- On Steam's newer game capsules, such as Discounts & Events or Your Personal Calendar on the front page, hover over a game and press <kbd>Q</kbd> to open its page, or <kbd>W</kbd> or <kbd>R</kbd> to pick "Add to wishlist" / "Remove from wishlist" or "Ignore Game" / "Remove from ignore list" from its ⋯ menu.
- In the recommendation boxes at the bottom of the Steam front page ("Since you wish for …"), hover anywhere over a box and press <kbd>Q</kbd> to open its game, <kbd>W</kbd> to add it to or remove it from your wishlist, or <kbd>R</kbd> to ignore or unignore it. The box's own buttons can only add, so the extension uses Steam's own wishlist and ignore functions instead.
- On Steam's sale pages, such as [Specials](https://store.steampowered.com/specials), hover over a game's tile and press <kbd>Q</kbd> to open it, or <kbd>W</kbd> to press the tile's own "Add to wishlist" / "Remove from wishlist" button. Those tiles have no Ignore, so <kbd>R</kbd> does nothing there.
- Over any other link to a game, <kbd>Q</kbd> opens its store page. On a game page, hovering over a different game makes the keys apply to that game instead of the page's.
- The Steam store shortcuts can be turned off in the settings.
- Shortcuts never fire while you're typing in a search box or other text field. A ticked checkbox or a clicked button doesn't count as typing, so the shortcuts keep working after you use a filter.
- All shortcuts can be changed, including combinations such as <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>Q</kbd>, or turned off.
- Keys go by their physical position, so they work with any keyboard layout.
- Wishlist, Follow and both Ignore shortcuts share a 0.5-second cooldown, because each one sends a request to Steam and pressing keys quickly can get you temporarily blocked. Turn on **Change the cooldown** in the settings to pick your own, from 0.25 to 2 seconds. Store has its own 1-second cooldown, so a double press doesn't open two tabs, and it never waits for the others. A press during a cooldown is ignored and the button flashes amber. Each tab has its own cooldowns.
- On steamdb.info, the popup is redrawn for a moment after Wishlist, Follow or Ignore. A key pressed then waits up to 1 second for the popup to come back instead of doing nothing.

### On the Steam store

| Game pages | Store lists and capsules: hover over a game |
|:---:|:---:|
| <img src="docs/steam-game-page-buttons.png" alt="Steam game page with Add to your wishlist, Follow and Ignore buttons, and the Ignore menu open showing Ignore This and Played on Another Platform" width="420"> | <img src="docs/steam-list-menu.png" alt="The menu of a game capsule on the Steam front page with Add to wishlist, Ignore Game and Preferences" width="200"> |
| <kbd>W</kbd> wishlist, <kbd>E</kbd> follow, <kbd>R</kbd> ignore, <kbd>T</kbd> played on another platform | <kbd>Q</kbd> open its page, <kbd>W</kbd> wishlist, <kbd>R</kbd> ignore |

## Requirements

- Chrome, Edge, Brave, Opera or another Chromium-based browser (version 121 or newer), or Firefox 140 or newer.
- On the Steam store: being signed in to Steam.
- For Wishlist, Follow and Ignore on steamdb.info:
  - Your Steam account linked to SteamDB (**Sign in** on steamdb.info).
  - The official [SteamDB extension](https://github.com/SteamDatabase/BrowserExtension), and being signed in to the Steam store in the same browser.

  steamdb.info only shows those buttons when SteamDB's extension is installed, and it carries them out; this one only presses the buttons for you. The Store shortcut works without either.

## Install

The extension isn't in the browser stores yet. Until it is, download it from GitHub's [Releases](https://github.com/razingo/hotkeys-steamdb/releases/latest): under **Assets**, take `popup-hotkeys-for-steamdb-<version>.zip`. It's the same ZIP that goes to the stores.

### Chrome, Edge, Brave, Opera

1. Unzip the ZIP into a new, empty folder.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose that folder (the one that contains `manifest.json`).
5. If a key does nothing in a steamdb.info or Steam store tab that was already open, reload it.

Keep the folder where it is: the browser loads the extension from it. To update, download the new ZIP from Releases, replace the folder's files with it, click the reload icon on the extension's card, then refresh open steamdb.info and Steam store tabs. Steam tabs keep running the previous version of `steam-page-click.js` until they're refreshed.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and choose the ZIP.

Firefox removes temporary add-ons when it restarts.

### From the source code

To run your own changes, build the extension with `build.ps1` (see [Development](#development)) and load the `dist/extension` folder it creates, the same way as above. The repository folder itself won't load in Chrome once you've run `npm install`, because of `node_modules`.

## What's new

See the [changelog](CHANGELOG.md).

## Settings

Click the extension's toolbar icon, or open its **Options** from the extensions page.

<img src="docs/settings-popup.png" alt="The settings popup: the Store, Wishlist, Follow, Ignore and Ignore: played elsewhere shortcuts on Q, W, E, R and T, each with a button to turn it off, and the options below" width="280">

- **Change a shortcut:** click it and press the new key or combination. <kbd>Esc</kbd> cancels, and <kbd>Tab</kbd> moves on without changing it.
- **Turn a shortcut off:** press <kbd>Backspace</kbd> or <kbd>Delete</kbd> while it's waiting for a key, or click **×**.
- **Browser shortcuts:** ones the browser or your system keeps for itself, such as <kbd>Ctrl</kbd> + <kbd>T</kbd> or <kbd>Ctrl</kbd> + <kbd>W</kbd> (<kbd>Cmd</kbd> on a Mac), can't be used. Common ones such as <kbd>Ctrl</kbd> + <kbd>F</kbd> or <kbd>Space</kbd> can, but you'll see a warning: on SteamDB popups and the Steam store they do this extension's action instead of the browser's. The list knows the differences between Windows, Linux and Mac, and between Chrome and Firefox.
- **Notes on shortcuts that won't work here:** shortcuts that came in through sync are checked too. If one can't work on this computer, its row says why and what to do: a key the browser keeps for itself, two actions on the same key (the one higher in the list wins), or a <kbd>Cmd</kbd> shortcut from a Mac, which usually does nothing on Windows or Linux. A shortcut shown in red does nothing until you change it. Nothing is changed for you, so it still works when you're back on the Mac.
- **Open the store page in a background tab:** on by default, so you stay on the page you're on. Off switches to the new tab.
- **Also on the Steam store:** turn the shortcuts on Steam's own pages on or off.
- **Change the cooldown:** off, Wishlist, Follow and both Ignores wait 0.5 seconds before they work again. Turn it on and a slider appears to pick your own, from 0.25 to 2 seconds. It's saved a moment after you stop moving it. Turning it off goes back to 0.5 seconds and keeps your pick for next time.
- **Sync settings between your browsers:** on by default, using your browser's sync when that's turned on. Turn it off to keep this browser's shortcuts to itself; the setting is per browser. When you turn it back on and the synced settings differ from this browser's, it asks which ones to keep.
- **Reset to defaults** restores Q / W / E / R / T and the settings above, the cooldown too, except sync. It asks for a second click first.
- The **About** tab and the buttons at the bottom link to this repository and to Buy Me a Coffee. The About tab also has **Copy details for a bug report**, see Troubleshooting.

Settings save immediately and apply to open tabs without reloading.

## Privacy

The extension collects no data and sends no requests of its own. On Steam's pages it only presses Steam's own buttons and menus, or calls the functions Steam's own menus use, so Steam receives exactly the requests it would get if you clicked. Your shortcut settings are stored with your browser's extension storage. So are your last 10 shortcut presses and what came of them (when, on which of the two sites, which shortcut, and the result, with no links or games), only in this browser and never synced, for the bug report details on the About tab. **Clear the key presses** there deletes them.

Permissions:

| Permission | Why |
|------------|-----|
| `storage` | Save your shortcut settings, and your last 10 shortcut presses for bug reports (this browser only) |
| `scripting`, and host permissions for the same two sites | Only on a fresh install in Chrome: add the shortcuts to steamdb.info and Steam store tabs that were already open, so you don't have to reload them. Chrome needs host permissions to find those tabs; they cover only the two sites the content scripts already run on, and add no install warning |
| Content script on `https://steamdb.info/*` | Listen for the shortcuts on SteamDB pages |
| Content script on `https://store.steampowered.com/*` | Listen for the shortcuts on Steam store pages |

It also opens new tabs, but only for `https://store.steampowered.com/` pages.

## How it works

SteamDB draws the popup itself, so the extension finds it by its visible text (the Store button and "Click to view screenshots", or all four button labels) rather than by the site's internal class names. When a shortcut is pressed while the popup is visible, it clicks the matching button, exactly as a mouse click would. A key whose button isn't in the popup (Wishlist, Follow or Ignore without the SteamDB extension, say) still reaches the page, but the popup's Store button flashes amber so you know it was heard.

On Steam store game pages, it finds the Wishlist, Follow and Ignore buttons in the box under the game's header by Steam's own ids and classes, so it works in any language Steam is set to, and presses whichever version is shown (e.g. "Follow" or "Following"). <kbd>T</kbd> presses "Played on Another Platform" in Steam's Ignore menu without opening it. In store lists and recommendation boxes, it uses the game under the mouse and calls the same functions Steam's own options menu uses (`GDynamicStore`), so <kbd>W</kbd> and <kbd>R</kbd> add or remove depending on whether the game is already on your wishlist or ignored. The "ON WISHLIST" and "IGNORED" badges are redrawn straight away, like with Steam's own menu, and again once Steam confirms the change. On Steam's newer capsules, it clicks the ⋯ button Steam shows while the mouse is over the capsule, then picks the option from its menu by its text, in English or Polish. On sale pages, it presses the wishlist button Steam shows on the tile under the mouse, found by Steam's class for it. Links to games, even with an "ON WISHLIST" badge, never count as buttons. The clicks happen through `steam-page-click.js`, which runs in the Steam page's own context: Steam's Wishlist button is a `javascript:` link, and browsers don't run those when an extension clicks them.

If SteamDB or Steam change those names or that text, the shortcuts can stop working. On Steam in a language other than English or Polish, <kbd>W</kbd> and <kbd>R</kbd> on capsules and the older boxes' own buttons don't work yet; game pages, store lists and sale pages do. Please [open an issue](https://github.com/razingo/hotkeys-steamdb/issues) if that happens.

### Files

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

### How the files depend on each other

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

The picture of the settings popup above is taken by a test, so after changing how the page looks, `npm run readme-image` takes it again (`docs/settings-popup.png`). A normal `npm test` leaves it alone.

To make a release: raise the version (`patch` for fixes, `minor` for something new), fill in the new CHANGELOG section, and merge that through a pull request. Then push a tag for the merged commit on `main`:

```powershell
powershell -ExecutionPolicy Bypass -File bump.ps1 patch
```

```powershell
$version = ( Get-Content manifest.json | ConvertFrom-Json ).version; git tag "v$version"; git push origin "v$version"
```

The tag starts `.github/workflows/release.yml`. It checks the tag matches `manifest.json` and the newest CHANGELOG heading, runs the tests, builds the ZIP and publishes the GitHub release with that ZIP and the CHANGELOG section as notes. What people download from Releases is exactly what was tested.

The tests run the extension's scripts in Chromium and Firefox on mock SteamDB and Steam store pages (one file per layout in `tests/pages/`), test the settings page, and load the packaged extension into Chromium. Those real-browser tests (`tests/extension.spec.js`) cover what a stand-in can't: Chrome's permissions for the install step, each key running once, the records in Chrome's own storage, and Q waking a stopped background script. They run on GitHub. The mock pages use Playwright's pretend clock, so tests skip ahead past the cooldowns instead of waiting for them, and they wait until the scripts have their settings rather than a fixed time. The flash colours and timings the tests use are read from the extension's own files. `tests/fixtures/` holds a few parts of real Steam pages, saved while signed in and trimmed to what the extension looks at, with nothing personal left; `tests/real-pages.spec.js` checks the finders against them. GitHub runs them, plus Firefox's add-on validator (`web-ext lint`), on every pull request and every push to `main`.

## Troubleshooting

**"Extension error … is not valid JSON" on SteamDB.** This message comes from the SteamDB extension: Steam answered a Wishlist, Follow or Ignore request with an error page. It usually means Steam is temporarily blocking requests (too many in a short time, a VPN, or Steam maintenance). Wait a few minutes and try again. Clicking the button with the mouse gives the same error.

**A key does nothing.** Make sure you're on steamdb.info with the popup open, or on the Steam store with the mouse over a game (or on a game's page) while signed in to Steam, and that you're not typing in a text field. Not every part of the store offers every action: sale pages have no Ignore, Follow works on game pages and on boxes with their own Follow button, and "Played on Another Platform" only works on game pages. If only <kbd>Q</kbd> works, and the game flashes amber when you press the others, check that your Steam account is linked to SteamDB and the SteamDB extension is installed (see Requirements). If it still doesn't work, the site may have changed its buttons; please open an issue. In the settings, the **About** tab's **Copy details for a bug report** button gives you text to paste into it: which shortcuts are active and why your last few shortcut presses did or didn't work, each with its reason in plain words. It stays on your computer until you paste it.

**A key flashes amber and does nothing.** Most often it's the cooldown: the key was pressed too soon after the one before. Wait a moment and press it again. The bug report details say "the cooldown" next to that press. If Steam starts refusing requests (the "not valid JSON" error above), turn on **Change the cooldown** in the settings and give it a longer one.

**Something works with the mouse but not with a key after updating.** Refresh the Steam tab. Steam pages keep the previous version of the extension's page script until they're reloaded.

**Steam's wishlist list looks out of date.** Steam's own wishlist data can lag a few seconds behind a change, for example on your wishlist page. The change itself has been made.

## Support

If the shortcuts save you some clicks, you can [buy me a coffee](https://buymeacoffee.com/razingo) ☕

## License

[MIT](LICENSE)

Steam is a trademark of Valve Corporation. All other names and trademarks belong to their respective owners.
