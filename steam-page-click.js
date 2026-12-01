'use strict';

// Runs in the Steam store page's own JavaScript context ("world": "MAIN" in the manifest), not the extension's.
// content.js decides what to do and sends an event; this script does it the way the page itself would.
// It's only needed for what the page alone can do: clicking javascript: links and calling Steam's own functions.
// Everything that can be decided from the page's markup is decided by hover-target.js before the event is sent.
//
// Events from content.js: hotkeys-steamdb:click, :toggle-wishlist, :toggle-ignore, :capsule-wishlist and :capsule-ignore.
// The action is part of the name because extra event data from the extension needs special handling in Firefox.
// Every event gets an answer on the same element: hotkeys-steamdb:done once it's done, or hotkeys-steamdb:unavailable
// when it can't be done. content.js flashes green or amber from that, and no answer at all means nobody's listening.
// This script never flashes anything itself.
//
// Pages could send these events themselves, but they can already do all of this on their own, so it gives them nothing new.

// Wrapped so nothing is added to the page's own global variables
( () =>
{

const Wait = ( ms ) => new Promise( ( resolve ) => setTimeout( resolve, ms ) );

// A fully transparent menu option doesn't count as shown. Every browser the manifest allows has checkVisibility.
const IsVisible = ( el ) => el.checkVisibility?.( { checkOpacity: true, checkVisibilityCSS: true } ) ?? true;

// Tells content.js what became of the event, so its flash and the bug report details say what really happened
const ReportDone = ( el ) => el.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:done', { bubbles: true } ) );
const ReportUnavailable = ( el ) => el.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:unavailable', { bubbles: true } ) );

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
 * Opens a menu, then waits up to half a second for an option matching the label and clicks it.
 * Only options that weren't already showing count, so an unrelated menu elsewhere on the page is never used.
 * If the option doesn't show up, Escape closes the menu again and the element it was for is reported unavailable.
 */
const PickMenuOption = async( open, selector, label, reportOn ) =>
{
	const before = new Set( VisibleOptions( selector ) );
	open();

	for( let attempt = 0; attempt < 20; attempt++ )
	{
		const option = VisibleOptions( selector ).find( ( el ) => !before.has( el ) && label.test( el.textContent ) );

		if( option )
		{
			option.click();
			ReportDone( reportOn );
			return;
		}

		await Wait( 25 );
	}

	document.dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Escape', code: 'Escape', bubbles: true } ) );
	ReportUnavailable( reportOn );
};

// Steam's "Add to your wishlist" button on game pages is a link to javascript:AddToWishlist(...).
// Browsers don't run javascript: links clicked from an extension's content script, but they do from here.
document.addEventListener( 'hotkeys-steamdb:click', ( e ) =>
{
	if( e.target instanceof HTMLElement )
	{
		e.target.click();
		ReportDone( e.target );
	}
} );

// A game in Steam's older store sections (data-ds-appid): store list rows, recommendation rows and boxes.
// Uses the same functions as Steam's own options menu (GDynamicStore), so it adds or removes depending on
// whether the game is already on the wishlist or ignored, and redraws the "ON WISHLIST" badges right away.
// Only the page can see those functions, which is why this check is here and not in hover-target.js.
// If Steam ever drops them, list rows fall back to their options menu.
const ToggleDynamicItem = ( item, kind ) =>
{
	if( !( item instanceof HTMLElement ) )
	{
		return;
	}

	const appid = Number( item.dataset.dsAppid );
	const store = window.GDynamicStore;
	const $ = window.$J;

	if( !appid || !store?.ModifyWishlist || !store.ModifyIgnoredApp || !$ )
	{
		const optionsButton = item.querySelector( '.ds_options' );

		if( optionsButton )
		{
			PickMenuOption( () => optionsButton.click(), '.ds_options_tooltip .option', MENU_LABELS[ kind ], item );
		}
		else
		{
			ReportUnavailable( item );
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

	// Steam updates its in-page lists before it sends the change, so the badges are redrawn straight away, like with
	// Steam's own menu. Once Steam's server answers they're redrawn again: if the change failed, Steam has undone it.
	if( kind === 'wishlist' )
	{
		store.ModifyWishlist( $( item ), appid, !!store.BIsAppOnWishlist?.( appid ), Redecorate, Redecorate );
	}
	else
	{
		store.ModifyIgnoredApp( $( item ), appid, !!store.BIsAppIgnored?.( appid ), Redecorate, Redecorate );
	}

	Redecorate();
	ReportDone( item );
};

document.addEventListener( 'hotkeys-steamdb:toggle-wishlist', ( e ) => ToggleDynamicItem( e.target, 'wishlist' ) );
document.addEventListener( 'hotkeys-steamdb:toggle-ignore', ( e ) => ToggleDynamicItem( e.target, 'ignore' ) );

// Steam's newer capsules (Discounts & Events, the Personal Calendar, ...). The event comes to the capsule's "..." button,
// which hover-target.js already found. Its menu has "Add to wishlist" / "Remove from wishlist",
// "Ignore Game" / "Remove from ignore list" and "Preferences". This opens it and picks the option.
const PickFromCapsuleMenu = ( menuButton, label ) =>
{
	if( menuButton instanceof HTMLElement )
	{
		PickMenuOption( () => menuButton.click(), '.contextMenuItem, [role="menuitem"]', label, menuButton );
	}
};

document.addEventListener( 'hotkeys-steamdb:capsule-wishlist', ( e ) => PickFromCapsuleMenu( e.target, MENU_LABELS.wishlist ) );
document.addEventListener( 'hotkeys-steamdb:capsule-ignore', ( e ) => PickFromCapsuleMenu( e.target, MENU_LABELS.ignore ) );

} )();
