# Popup Hotkeys for SteamDB

A browser extension that adds keyboard shortcuts to the **Store**, **Wishlist**, **Follow** and **Ignore** buttons in the game popup on [steamdb.info](https://steamdb.info/).

Hover over a game, press a key, done. No more moving the mouse into the popup and overshooting it so it disappears.

It also works on the Steam store. On game pages, <kbd>W</kbd>, <kbd>E</kbd>, <kbd>R</kbd> and <kbd>T</kbd> press Steam's own Wishlist, Follow and Ignore buttons (<kbd>T</kbd> ignores a game as played elsewhere, on another platform). Almost everywhere else on the store (the front page, store lists, recommendations, sale pages such as Specials) you can hover over a game and press <kbd>Q</kbd>, <kbd>W</kbd> or <kbd>R</kbd>. It does nothing on any other site.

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

<img src="docs/settings-popup.png" alt="The settings popup: the Store, Wishlist, Follow, Ignore and Ignore: played elsewhere shortcuts on Q, W, E, R and T, each with a button to turn it off, and the other settings below" width="280">

- **Change a shortcut:** click it and press the new key or combination. <kbd>Esc</kbd> cancels, and <kbd>Tab</kbd> moves on without changing it.
- **Turn a shortcut off:** press <kbd>Backspace</kbd> or <kbd>Delete</kbd> while it's waiting for a key, or click **×**.
- **Browser shortcuts:** ones the browser or your system keeps for itself, such as <kbd>Ctrl</kbd> + <kbd>T</kbd> or <kbd>Ctrl</kbd> + <kbd>W</kbd> (<kbd>Cmd</kbd> on a Mac), can't be used. Common ones such as <kbd>Ctrl</kbd> + <kbd>F</kbd> or <kbd>Space</kbd> can, but you'll see a warning: on SteamDB popups and the Steam store they do this extension's action instead of the browser's. The list knows the differences between Windows, Linux and Mac, and between Chrome and Firefox.
- **Shortcuts that won't work on this computer:** shortcuts that came in through sync are checked too. If one can't work here, its row says why and what to do: a key the browser keeps for itself, two actions on the same key (the one higher in the list wins), or a <kbd>Cmd</kbd> shortcut from a Mac, which usually does nothing on Windows or Linux. A shortcut shown in red does nothing until you change it.
  Nothing is changed for you, so it still works when you're back on the Mac.
- **Open the store page in a background tab:** on by default, so you stay on the page you're on. Off switches to the new tab.
- **Also on the Steam store:** turn the shortcuts on Steam's own pages on or off.
- **Change the cooldown:** off, Wishlist, Follow and both Ignores wait 0.5 seconds before they work again. Turn it on and a slider appears to pick your own, from 0.25 to 2 seconds. It's saved a moment after you stop moving it. Turning it off goes back to 0.5 seconds and keeps your pick for next time.
- **Sync settings between your browsers:** on by default, using your browser's sync when that's turned on. Turn it off to keep this browser's shortcuts to itself; the setting is per browser. When you turn it back on and the synced settings differ from this browser's, it asks which ones to keep.
- **Reset to defaults** restores Q / W / E / R / T and the other settings, the cooldown included. Sync stays as it is. It asks for a second click first.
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

How the code is organised, which file does what and how the tests work is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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

## Troubleshooting

**"Extension error … is not valid JSON" on SteamDB.** This message comes from the SteamDB extension: Steam answered a Wishlist, Follow or Ignore request with an error page. It usually means Steam is temporarily blocking requests (too many in a short time, a VPN, or Steam maintenance). Wait a few minutes and try again. Clicking the button with the mouse gives the same error.

**A key does nothing.** Check these, in order:

- You're on steamdb.info with the popup open, or on the Steam store with the mouse over a game (or on a game's page) while signed in to Steam, and you're not typing in a text field.
- The part of the store you're on offers that action. Sale pages have no Ignore, Follow works on game pages and on boxes with their own Follow button, and "Played on Another Platform" only works on game pages.
- If only <kbd>Q</kbd> works, and the game flashes amber when you press the others, your Steam account has to be linked to SteamDB and the SteamDB extension installed (see Requirements).
- If it still doesn't work, the site may have changed its buttons. Please open an issue. In the settings, the **About** tab's **Copy details for a bug report** button gives you text to paste into it: which shortcuts are active and why your last few shortcut presses did or didn't work, each with its reason in plain words. It stays on your computer until you paste it.

**A key flashes amber and does nothing.** Most often it's the cooldown: the key was pressed too soon after the one before. Wait a moment and press it again. The bug report details say "the cooldown" next to that press. If Steam starts refusing requests (the "not valid JSON" error above), turn on **Change the cooldown** in the settings and give it a longer one.

**Something works with the mouse but not with a key after updating.** Refresh the Steam tab. Steam pages keep the previous version of the extension's page script until they're reloaded.

**Steam's wishlist list looks out of date.** Steam's own wishlist data can lag a few seconds behind a change, for example on your wishlist page. The change itself has been made.

## Support

If the shortcuts save you some clicks, you can [buy me a coffee](https://buymeacoffee.com/razingo) ☕

## License

[MIT](LICENSE)

Steam is a trademark of Valve Corporation. All other names and trademarks belong to their respective owners.
