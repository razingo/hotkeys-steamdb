# Popup Hotkeys for SteamDB

A browser extension that adds keyboard shortcuts to the **Store**, **Wishlist**, **Follow** and **Ignore** buttons in the game popup on [steamdb.info](https://steamdb.info/).

Hover over a game, press a key, done. No more moving the mouse into the popup and overshooting it so it disappears.

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/jponhmpomellaghnlchdcohjfdpgjgai) (also for Edge, Brave and Opera) or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/popup-hotkeys-for-steamdb/), or [install the newest version from GitHub](#install).

It also works on the Steam store. On game pages, <kbd>W</kbd>, <kbd>E</kbd>, <kbd>R</kbd> and <kbd>T</kbd> press Steam's own Wishlist, Follow and Ignore buttons (<kbd>T</kbd> is Ignore: played elsewhere). Almost everywhere else on the store (the front page, store lists, recommendations, sale pages such as Specials) you can hover over a game and press <kbd>Q</kbd>, <kbd>W</kbd> or <kbd>R</kbd> (sale pages have no Ignore, so no <kbd>R</kbd> there). It does nothing on any other site.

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
| <kbd>T</kbd> | Ignore: played elsewhere. Steam store game pages only: picks "Played on Another Platform", the second option in Steam's Ignore menu |

- On steamdb.info, shortcuts work while a game popup is open.
- On a Steam store game page, <kbd>W</kbd>, <kbd>E</kbd>, <kbd>R</kbd> and <kbd>T</kbd> work whenever Steam shows its Wishlist, Follow and Ignore buttons, which is when you're signed in to Steam. <kbd>Q</kbd> does nothing there, since you're already on the store page. A key with no button on that page flashes the game's title amber.
- In Steam store lists, such as the tabs on the front page or search results, hover over a game and press <kbd>Q</kbd> to open its page, <kbd>W</kbd> to add it to or remove it from your wishlist, or <kbd>R</kbd> to ignore or unignore it. The game flashes blue once Steam's server has taken the change, which can take a few seconds.
- On Steam's newer game capsules, such as Discounts & Events or Your Personal Calendar on the front page, hover over a game and press <kbd>Q</kbd> to open its page, or <kbd>W</kbd> or <kbd>R</kbd> to pick "Add to wishlist" / "Remove from wishlist" or "Ignore Game" / "Remove from ignore list" from its ⋯ menu. The extension finds the option by its words, so here <kbd>W</kbd> needs Steam in English or Polish, and <kbd>R</kbd> may too. Game pages, store lists, sale pages and the recommendation boxes below work in any language.
- In the recommendation boxes at the bottom of the Steam front page ("Since you wish for …"), hover anywhere over a box and press <kbd>Q</kbd> to open its game, <kbd>W</kbd> to add it to or remove it from your wishlist, or <kbd>R</kbd> to ignore or unignore it. The box's own buttons can only add, so the extension uses Steam's own wishlist and ignore functions instead. The game flashes blue once Steam's server has taken the change, which can take a few seconds.
- On Steam's sale pages, such as [Specials](https://store.steampowered.com/specials), hover over a game's tile and press <kbd>Q</kbd> to open it, or <kbd>W</kbd> to press the tile's own "Add to wishlist" / "Remove from wishlist" button. Those tiles have no Ignore, so <kbd>R</kbd> only flashes the game amber.
- Over any other link to a game, <kbd>Q</kbd> opens its store page. On a game page, hovering over a different game makes the keys apply to that game instead of the page's.
- The Steam store shortcuts can be turned off in the settings.
- Shortcuts never fire while you're typing in a search box or other text field. A ticked checkbox or a clicked button doesn't count as typing, so the shortcuts keep working after you use a filter.
- All shortcuts can be changed, including combinations such as <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>Q</kbd>, or turned off.
- Keys go by their physical position, so they work with any keyboard layout.
- Wishlist, Follow and both Ignore shortcuts share a 0.5-second cooldown, because each one sends a request to Steam and pressing keys quickly can get you temporarily blocked. Turn on **Change the cooldown** in the settings to pick your own, from 0.25 to 2 seconds. In store lists and recommendation boxes, the next press also has to wait until Steam has answered the one before, 5 seconds at most. Store has its own 1-second cooldown, so a double press doesn't open two tabs, and it never waits for the others. A press during a cooldown is ignored and the button flashes amber. Each tab has its own cooldowns.
- On steamdb.info, the popup is redrawn for a moment after Wishlist, Follow or Ignore. A key pressed then waits up to 1 second for the popup to come back instead of doing nothing.

### On the Steam store

| Game pages | Store lists and capsules: hover over a game |
|:---:|:---:|
| <img src="docs/steam-game-page-buttons.png" alt="Steam game page with Add to your wishlist, Follow and Ignore buttons, and the Ignore menu open showing Ignore This and Played on Another Platform" width="420"> | <img src="docs/steam-list-menu.png" alt="The menu of a game capsule on the Steam front page with Add to wishlist, Ignore Game and Preferences" width="200"> |
| <kbd>W</kbd> wishlist, <kbd>E</kbd> follow, <kbd>R</kbd> ignore, <kbd>T</kbd> played elsewhere | <kbd>Q</kbd> open its page, <kbd>W</kbd> wishlist, <kbd>R</kbd> ignore |

## Requirements

- Chrome, Edge, Brave, Opera or another Chromium-based browser (version 121 or newer), or Firefox 140 or newer. Opera has its own numbers: 107 or newer.
- For Wishlist, Follow and Ignore on the Steam store: being signed in to Steam. The Store shortcut works without.
- For Wishlist, Follow and Ignore on steamdb.info:
  - Your Steam account linked to SteamDB (**Sign in** on steamdb.info).
  - The official [SteamDB extension](https://github.com/SteamDatabase/BrowserExtension), and being signed in to the Steam store in the same browser.

  steamdb.info only shows those buttons when SteamDB's extension is installed, and it carries them out; this one only presses the buttons for you. The Store shortcut works without either.

## Install

The easiest way is your browser's store: the [Chrome Web Store](https://chromewebstore.google.com/detail/jponhmpomellaghnlchdcohjfdpgjgai) (also for Edge, Brave and Opera) or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/popup-hotkeys-for-steamdb/). It then updates by itself. The stores can be a few versions behind GitHub, and older versions have fewer features. This page describes the newest version. Before 1.5.0, the default keys were <kbd>S</kbd>, <kbd>W</kbd>, <kbd>F</kbd> and <kbd>I</kbd>, and nothing worked on the Steam store.

For the newest version, download it from GitHub's [Releases](https://github.com/razingo/hotkeys-steamdb/releases/latest): under **Assets**, take `popup-hotkeys-for-steamdb-<version>.zip`, and follow the steps for your browser below. To check that a download came from this repository's release workflow, install [GitHub's command line tool](https://cli.github.com/), sign in with `gh auth login` and run `gh attestation verify <the zip> --repo razingo/hotkeys-steamdb`.

### Chrome, Edge, Brave, Opera

Use the store's copy or this one, not both: the browser counts them as two extensions, and your shortcuts don't move over.

1. Unzip the ZIP into a new, empty folder.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose that folder (the one that contains `manifest.json`).
5. If a key does nothing in a steamdb.info or Steam store tab the browser had put to sleep, reload it.

Keep the folder where it is: the browser loads the extension from it. To update, download the new ZIP from Releases, replace the folder's files with it, and click the reload icon on the extension's card. Open steamdb.info and Steam store tabs pick up the new version by themselves. Only when you update from 1.11.18 or older, refresh them once.

### Firefox

The normal way is [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/popup-hotkeys-for-steamdb/). To try the newest version from GitHub first:

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and choose the ZIP.

Firefox removes temporary add-ons when it restarts. If you have the one from Firefox Add-ons, this copy takes its place until then.

### From the source code

To run your own changes, build the extension with `build.ps1` (see [the contributor notes](docs/ARCHITECTURE.md#development)) and load the `dist/extension` folder it creates, the same way as above. In Firefox, choose the `manifest.json` in it. Load that folder, not the repository's: it's exactly what ships, without the tests and tools.

## What's new

See the [changelog](CHANGELOG.md).

## Settings

Click the extension's toolbar icon, or open its **Options** from the extensions page.

<img src="docs/settings-popup.png" alt="The settings window: the Store, Wishlist, Follow, Ignore and Ignore: played elsewhere shortcuts on Q, W, E, R and T, each with a button to turn it off, and the other settings below" width="280">

- **Change a shortcut:** click it and press the new key or combination. <kbd>Esc</kbd> or <kbd>Tab</kbd> cancels.
- **Turn a shortcut off:** press <kbd>Backspace</kbd> or <kbd>Delete</kbd> while it's waiting for a key, or click **×**.
- **Browser shortcuts:** some keys belong to your browser or system, such as <kbd>Ctrl</kbd> + <kbd>T</kbd> or <kbd>Ctrl</kbd> + <kbd>W</kbd> (<kbd>Cmd</kbd> on a Mac), and can't be used. Others, such as <kbd>Ctrl</kbd> + <kbd>F</kbd> or <kbd>Space</kbd>, can be used but show a warning: when the shortcut has something to do (a game under the mouse, or a game page), the page doesn't get the key, so the browser's own use of it doesn't happen. Everywhere else on those sites the key works as usual. The list knows the differences between Windows, Linux and Mac, and between Chrome and Firefox.
- **Shortcuts that won't work on this computer:** shortcuts that came in through sync are checked too. If one can't work here, its row says why and what to do: a key the browser keeps for itself, two actions on the same key (the one higher in the list wins), or a <kbd>Cmd</kbd> shortcut from a Mac, which usually does nothing on Windows or Linux. A shortcut with a red message under it does nothing until you change it. An amber one, like the <kbd>Cmd</kbd> case, is only a warning.
  Nothing is changed for you, so it still works when you're back on the Mac.
- **Open the store page in a background tab:** on by default, so you stay on the page you're on. Off switches to the new tab.
- **Also on the Steam store:** turn the shortcuts on Steam's own pages on or off.
- **Change the cooldown:** off, Wishlist, Follow and both Ignores wait 0.5 seconds before they work again. Turn it on and a slider appears to pick your own, from 0.25 to 2 seconds. It's saved a moment after you stop moving it. Turning it off goes back to 0.5 seconds and keeps your pick for next time.
- **Sync settings between your browsers:** on by default, using your browser's sync when that's turned on. Turn it off to keep this browser's shortcuts to itself; the setting is per browser. When you turn it back on and the synced settings differ from this browser's, it asks which ones to keep. Right after installing, it waits for your synced settings to arrive (for up to a day) and keeps any change you make in this browser until then, so a new computer can't overwrite the shortcuts on your others; if they arrive different from yours, it asks the same question. If the synced settings ever can't be read, the shortcuts stop working until they can be, and the settings page offers **Turn sync off in this browser**: it goes back to this browser's own earlier settings, or the defaults if it has none, and your synced settings are left as they are, for when you turn it back on.
- **Reset to defaults** restores Q / W / E / R / T and the other settings, the cooldown included. Sync stays as it is. It asks for a second click first, and holding a key down doesn't count as one.
- The **About** tab and the buttons at the bottom link to this repository and to Buy Me a Coffee. The About tab also has **Copy details for a bug report**, see Troubleshooting.

Settings save immediately and apply to open tabs without reloading.

## Privacy

The extension sends no data anywhere and makes no requests of its own. On Steam it only presses Steam's own buttons and menus, or uses the same options Steam's own menus use, so Steam sees the same requests as if you had clicked. A web page can't press your shortcuts for you: only keys you pressed count. Your shortcut settings are stored with your browser's extension storage, and your browser's own sync copies them to your other browsers, if sync is on in both the browser and the extension's settings. The time you installed the extension is stored too, to wait for your synced settings. So are your last 10 shortcut presses and what came of them (when, on which of the two sites, which shortcut, the result, which kind of page part it was on, what was missing if it failed, and the page's language, with no links or games), only in this browser and never synced, for the bug report details on the About tab. **Clear the shortcut presses** there deletes them. Presses in private windows aren't kept.

What a page on those two sites can notice: that a key you pressed was taken by a shortcut, and for that one press, which action it was and whether it flashed blue or amber. A Steam store page can also tell that the extension is installed, without any press, because a small part of it runs inside Steam's own page to do the clicks. It can't see your settings, your other shortcuts or the presses kept for the bug report. That part doesn't run where you sign in, sign up, pay, look at your cart, add funds or change your account.

Permissions:

| Permission | Why |
|------------|-----|
| `storage` | Save your shortcut settings and, in this browser only, when you installed the extension and your last 10 shortcut presses for bug reports |
| `scripting`, and host permissions for the same two sites | Only when the extension is installed or updated in Chrome: lets the shortcuts work in steamdb.info and Steam store tabs that were already open, with the new version right away after an update. Chrome needs host permissions to find those tabs. They cover only those two sites and add no install warning |
| Content script on `https://steamdb.info/*` | Listen for the shortcuts on SteamDB pages |
| Content script on `https://store.steampowered.com/*` | Listen for the shortcuts on Steam store pages |

It also opens new tabs: Steam store pages of games, packages and bundles when you press the Store shortcut, and its own settings page once, right after installing.

Found a security problem? Please report it privately, see [SECURITY.md](SECURITY.md).

## Contributing

How it finds games on each page, how the code is organised, how to run the tests and how a release is made are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). If SteamDB or Steam change their pages, the shortcuts can stop working, so please [open an issue](https://github.com/razingo/hotkeys-steamdb/issues) if that happens.

## Troubleshooting

**"Extension error … is not valid JSON" on SteamDB.** This message comes from the SteamDB extension: Steam answered a Wishlist, Follow or Ignore request with an error page. It usually means Steam is temporarily blocking requests (too many in a short time, a VPN, or Steam maintenance). Wait a few minutes and try again. Clicking the button with the mouse gives the same error.

**A key does nothing.** Check these, in order:

- You're on steamdb.info with the popup open, or on the Steam store with the mouse over a game (or on a game's page), and you're not typing in a text field. On the Steam store, everything but Store needs you to be signed in to Steam.
- In the extension's settings, the shortcut isn't off and has no red message under it, and **Also on the Steam store** is on if you're there. If the page says it couldn't read your settings, no shortcut works until it can.
- The part of the store you're on offers that action. Sale pages have no Ignore, Follow works on game pages and on boxes with their own Follow button, and "Played on Another Platform" only works on game pages.
- If only <kbd>Q</kbd> works, and the game flashes amber when you press the others: on steamdb.info, your Steam account has to be linked to SteamDB and the SteamDB extension installed (see Requirements). On the Steam store, you're probably signed out of Steam. If you're signed in, only <kbd>Q</kbd> works at that spot, or Steam is in a language the extension can't read there (see Shortcuts).
- If it still doesn't work, the site may have changed its buttons. Please open an issue. In the settings, the **About** tab's **Copy details for a bug report** button gives you text to paste into it: which shortcuts are active and why your last 10 shortcut presses did or didn't work, each with its reason in plain words and the time to the minute. Each press line also says, in brackets, which kind of page the key found, why Steam's page couldn't do it when it couldn't, and the page's language, so a report points at what changed. It stays on your computer until you paste it.

**A key flashes amber and does nothing.** The bug report details say why next to that press.

- Most often it's the cooldown (the key was pressed too soon after the one before) or Steam hadn't answered the one before yet. Wait a moment and press it again. If the one before was the same key on the same game, don't: that press is already on its way.
- The game has no button for that key there, or a capsule's menu is in a language the extension can't read (see Shortcuts).
- In store lists and recommendation boxes, Steam may not have answered within 5 seconds. The change may have gone through all the same, and the game's badge can't tell you, since it changes right away. Reload the page and look at the game again before you press the key: a second press takes the change back.
- Steam is refusing requests (the "not valid JSON" error above, or "Steam didn't save it" in the details). Turn on **Change the cooldown** in the settings and give it a longer one.
- On a game page, a title that flashes amber for <kbd>W</kbd>, <kbd>E</kbd>, <kbd>R</kbd> and <kbd>T</kbd> means the Wishlist, Follow and Ignore buttons weren't found. Sign in to Steam, and if you are signed in, please open an issue.

**Something works with the mouse but not with a key after updating.** Refresh the Steam tab. Updating from 1.11.18 or older leaves open tabs on the previous version until they're reloaded; newer versions update them by themselves. If it still happens after a refresh, please open an issue.

**In Firefox, nothing works on the Steam store.** The Steam store needs version 1.5.0 or newer (`about:addons` shows yours). If you have that, Firefox may not have allowed the extension there: it doesn't ask when an update adds a site, so this happens after going from 1.4.0 or older to a newer version. Open `about:addons`, click the extension, then **Permissions and data**, and allow store.steampowered.com.

**Steam's wishlist list looks out of date.** Steam's own wishlist data can lag a few seconds behind a change, for example on your wishlist page. The change itself has been made.

## Support

If the shortcuts save you some clicks, you can [buy me a coffee](https://buymeacoffee.com/razingo).

## License

[MIT](LICENSE)

Steam is a trademark of Valve Corporation. All other names and trademarks belong to their respective owners.
