'use strict';

// Needs: nothing from the other files, which it couldn't see anyway
//
// Runs in the Steam store page's own JavaScript context ("world": "MAIN" in the manifest), not the extension's.
// content.js decides what to do and sends an event; this script does it the way the page itself would.
// It's only needed for what the page alone can do: clicking javascript: links and calling Steam's own functions.
// Everything that can be decided from the page's markup is decided by hover-target.js before the event is sent.
//
// Events from content.js: hotkeys-steamdb:click, :toggle-wishlist, :toggle-ignore, :capsule-wishlist and :capsule-ignore
// (HANDLERS at the bottom).
// The action is part of the name because extra event data from the extension needs special handling in Firefox.
// Every event gets an answer on the document: hotkeys-steamdb:done:<press id> once it's done, or when it can't be done,
// one of ANSWERS below that says why: failed (Steam's own function said the request failed), no-menu-button, no-option
// (the menu didn't show it within the time content.js gives it, data-hotkeys-wait) or script-error (something threw).
// Steam's own wishlist and ignore functions are the exception to that time: they answer when Steam's server does, and
// content.js waits longer for them. content.js flashes blue or amber from the answer, and no answer at all means
// nobody's listening or Steam never called back. This script never flashes anything itself.
//
// Pages could send these events themselves, but they can already do all of this on their own, so it gives them nothing new.

// Wrapped so nothing is added to the page's own global variables, except the one mark that it's running here
( () =>
{

// Never on the pages where you sign in or up, pay, look at your cart, add funds or change your account. The manifest
// leaves them out (exclude_matches) and so does background.js when it adds this file to open tabs, but a tab can move to
// one of them while that happens. tests/package-scripts.node.spec.js checks this list matches the manifest's.
const NOT_ON = [ '/login/', '/checkout/', '/account/', '/join/', '/cart/', '/steamaccount/' ];

if( NOT_ON.some( ( start ) => location.pathname.startsWith( start ) ) )
{
	return;
}

// 1.11.18 and older mark the page with true, and never stand aside. Firefox may add this copy next to one of them after
// an update, and both answering would count every press twice, so the old one keeps the page until it's reloaded.
// A page element named like the mark isn't true, so it can't stop this script.
if( window.__popupHotkeysPageClick === true )
{
	return;
}

// One copy answers, the newest. On install and on updates background.js adds this file to Steam tabs that were already
// open, where the old version's copy may still be listening. Each copy puts its own mark on the page, and acts only
// while the mark is still its own: a newer copy replaces it. A page element named like the mark can't match it.
// Steam's own scripts could change it, but they could already do anything this script does.
const mark = {};
window.__popupHotkeysPageClick = mark;

const Wait = ( ms ) => new Promise( ( resolve ) => setTimeout( resolve, ms ) );

// A fully transparent menu option doesn't count as shown. Every browser the manifest allows has checkVisibility.
const IsVisible = ( el ) => el.checkVisibility( { checkOpacity: true, checkVisibilityCSS: true } );

/**
 * What content.js sent along with an event: the press's id, which goes into the answer's name so it can only settle
 * that press, and how long this may take. Read as soon as the event comes, because content.js removes them right after.
 * @returns {{el: HTMLElement, id: string, wait: number}|null}
 */
const PressOf = ( el ) => el instanceof HTMLElement ? { el, id: el.dataset.hotkeysPress, wait: Number( el.dataset.hotkeysWait ) } : null;

// Tells content.js what became of the press ('done', or why not: ANSWERS in page-bridge.js has the same names, and
// tests/steam-store.spec.js checks they match), so its flash and the bug report details say what really happened.
// It goes out on the document, not on the pressed element: Steam may redraw the list before it answers, and an element
// that's gone from the page can't pass the event on.
const Report = ( press, answer ) => document.dispatchEvent( new CustomEvent( `hotkeys-steamdb:${answer}:${press.id}` ) );

// Menu options have no ids or classes of their own, so they're picked by their text, in each language we have
// real Steam pages of. English: "Add to wishlist", "Remove from wishlist", "Ignore Game", "Remove from ignore list".
// Polish (seen on Steam in Polish): "Dodaj do listy życzeń", "Ignoruj grę", "Preferencje". Any form of "życzeń" and
// "ignor" counts, so the remove options match too.
const MENU_LABELS = {
	wishlist: /wishlist|życzeń/i,
	ignore: /ignor/i,
};

const VisibleOptions = ( selector ) => [ ...document.querySelectorAll( selector ) ].filter( IsVisible );

/**
 * Opens a menu, then waits for an option matching the label and clicks it, for as long as content.js said it may
 * take (press.wait). Only options that weren't already showing count, so an unrelated menu elsewhere on the page is
 * never used. If the option doesn't show up in time, Escape closes the menu again and the press is reported unavailable.
 */
const PickMenuOption = async( open, selector, label, press ) =>
{
	const deadline = performance.now() + press.wait;
	const before = new Set( VisibleOptions( selector ) );
	open();

	while( performance.now() < deadline )
	{
		const option = VisibleOptions( selector ).find( ( el ) => !before.has( el ) && label.test( el.textContent ) );

		if( option )
		{
			option.click();
			Report( press, 'done' );
			return;
		}

		await Wait( 25 );
	}

	document.dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Escape', code: 'Escape', bubbles: true } ) );
	Report( press, 'no-option' );
};

// Steam's "Add to your wishlist" button on game pages is a link to javascript:AddToWishlist(...).
// Browsers don't run javascript: links clicked from an extension's content script, but they do from here.
const ClickButton = ( target ) =>
{
	const press = PressOf( target );

	if( press )
	{
		press.el.click();
		Report( press, 'done' );
	}
};

// A game in Steam's older store sections (data-ds-appid): store list rows, recommendation rows and boxes.
// Uses the same functions as Steam's own options menu (GDynamicStore), so it adds or removes depending on
// whether the game is already on the wishlist or ignored, and redraws the "ON WISHLIST" badges right away.
// Only the page can see those functions, which is why this check is here and not in hover-target.js.
// If Steam ever drops them, list rows fall back to their options menu.
// Steam's functions say when the server has answered: done once it took the change, failed when the request failed.
// They have no time limit, so if they never call back neither does this, and content.js gives up after a while.
// Any reply from the server counts as taking it: Steam's own code doesn't look inside the reply either.

// The two functions, by what they change, and the one that says whether it's already so
const STORE_CALLS = {
	wishlist: { modify: 'ModifyWishlist', isSo: 'BIsAppOnWishlist' },
	ignore: { modify: 'ModifyIgnoredApp', isSo: 'BIsAppIgnored' },
};

const ToggleDynamicItem = ( target, kind ) =>
{
	const press = PressOf( target );

	if( !press )
	{
		return;
	}

	const calls = STORE_CALLS[ kind ];

	// Only the two kinds there are. Anything else is a mistake somewhere here, not something to guess at.
	if( !calls )
	{
		Report( press, 'script-error' );
		return;
	}

	const item = press.el;
	const appid = Number( item.dataset.dsAppid );
	const store = window.GDynamicStore;
	const $ = window.$J;

	if( !appid || typeof store?.[ calls.modify ] !== 'function' || typeof store[ calls.isSo ] !== 'function' || !$ )
	{
		const optionsButton = item.querySelector( '.ds_options' );

		if( optionsButton )
		{
			PickMenuOption( () => optionsButton.click(), '.ds_options_tooltip .option', MENU_LABELS[ kind ], press );
		}
		else
		{
			Report( press, 'no-menu-button' );
		}

		return;
	}

	// Redraw the "ON WISHLIST" / "IGNORED" badges on every copy of this game on the page. Steam skips games it has
	// already decorated unless forced, and its forced redraw doesn't clear the ignored look, so that's cleared first.
	const Redecorate = () =>
	{
		const $copies = $( `[data-ds-appid="${appid}"]` );
		$copies.removeClass?.( 'ds_ignored' );
		store.DecorateDynamicItems?.( $copies, true );
	};

	// Redrawing is only looking after the badges: if Steam changed something there, the press itself still went through
	const SafeRedecorate = () =>
	{
		try
		{
			Redecorate();
		}
		catch
		{
			// Left as it is
		}
	};

	// Steam updates its in-page lists before it sends the change, so the badges are redrawn straight away, like with
	// Steam's own menu. Once Steam's server answers they're redrawn again: if the change failed, Steam has undone it.
	store[ calls.modify ]( $( item ), appid, !!store[ calls.isSo ]( appid ), () =>
	{
		SafeRedecorate();
		Report( press, 'done' );
	}, () =>
	{
		SafeRedecorate();
		Report( press, 'failed' );
	} );

	SafeRedecorate();
};

// Steam's newer capsules (Discounts & Events, the Personal Calendar, ...). The event comes to the capsule's "..." button,
// which hover-target.js already found. Its menu has "Add to wishlist" / "Remove from wishlist",
// "Ignore Game" / "Remove from ignore list" and "Preferences". This opens it and picks the option.
const PickFromCapsuleMenu = ( menuButton, label ) =>
{
	const press = PressOf( menuButton );

	if( press )
	{
		PickMenuOption( () => press.el.click(), '.contextMenuItem, [role="menuitem"]', label, press );
	}
};

// Every event content.js can send, named after what's done (PageBridge.EVENTS in page-bridge.js has the same list,
// and tests/steam-store.spec.js sends each one and checks it gets an answer)
const HANDLERS = {
	'click': ClickButton,
	'toggle-wishlist': ( target ) => ToggleDynamicItem( target, 'wishlist' ),
	'toggle-ignore': ( target ) => ToggleDynamicItem( target, 'ignore' ),
	'capsule-wishlist': ( target ) => PickFromCapsuleMenu( target, MENU_LABELS.wishlist ),
	'capsule-ignore': ( target ) => PickFromCapsuleMenu( target, MENU_LABELS.ignore ),
};

for( const [ name, handle ] of Object.entries( HANDLERS ) )
{
	document.addEventListener( `hotkeys-steamdb:${name}`, ( e ) =>
	{
		// Read now: content.js takes the id off the element right after the event. An event without one isn't from
		// content.js, and an older copy leaves it to the newest.
		const press = PressOf( e.target );

		if( !press?.id || window.__popupHotkeysPageClick !== mark )
		{
			return;
		}

		// If Steam changed something and a handler throws, say so at once instead of leaving the press unanswered
		const Failed = () => Report( press, 'script-error' );

		try
		{
			Promise.resolve( handle( e.target ) ).catch( Failed );
		}
		catch
		{
			Failed();
		}
	} );
}

} )();
