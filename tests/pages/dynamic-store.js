// @ts-check
'use strict';

// Steam's own wishlist and ignore functions, used by the list and front pages, as a mock page for the tests. Shaped like the real markup the finders look at.

/**
 * Page script: a stand-in for Steam's own wishlist and ignore functions (GDynamicStore and jQuery's $J),
 * which steam-page-click.js uses for games with data-ds-appid. Changes are recorded in window.clicks.wishlist and
 * .ignore as app IDs, "remove:<app ID>" when removing. wishlistedIds are already on the wishlist.
 */
const FakeDynamicStore = ( wishlistedIds = [] ) => `
	// jQuery-like: selector strings become a list with removeClass, elements stay as they are
	window.$J = ( x ) => typeof x !== 'string' ? x : {
		elements: [ ...document.querySelectorAll( x ) ],
		removeClass( name ) { this.elements.forEach( ( el ) => el.classList.remove( name ) ); return this; },
	};
	window.GDynamicStore = {
		wishlist: new Set( ${JSON.stringify( wishlistedIds.map( Number ) )} ),
		ignored: new Set(),
		BIsAppOnWishlist( appid ) { return this.wishlist.has( appid ); },
		BIsAppIgnored( appid ) { return this.ignored.has( appid ); },
		// Like Steam's: the in-page list changes at once, the server answers a moment later
		ModifyWishlist( $el, appid, remove, onSuccess ) { this.wishlist[ remove ? 'delete' : 'add' ]( appid ); clicks.wishlist.push( ( remove ? 'remove:' : '' ) + appid ); setTimeout( () => onSuccess?.( appid ), 300 ); },
		ModifyIgnoredApp( $el, appid, remove, onSuccess ) { this.ignored[ remove ? 'delete' : 'add' ]( appid ); clicks.ignore.push( ( remove ? 'remove:' : '' ) + appid ); setTimeout( () => onSuccess?.( appid ), 300 ); },
		// Like Steam's: does nothing unless forced, and doesn't clear ds_ignored itself
		DecorateDynamicItems( $items, force )
		{
			if( !force ) return;
			for( const el of $items.elements || [] )
			{
				const appid = Number( el.dataset.dsAppid );
				el.classList.remove( 'ds_wishlist' );
				if( this.wishlist.has( appid ) ) el.classList.add( 'ds_wishlist' );
				else if( this.ignored.has( appid ) ) el.classList.add( 'ds_ignored' );
			}
		},
	};`;

module.exports = { FakeDynamicStore };
