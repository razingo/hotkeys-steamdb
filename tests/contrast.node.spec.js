// @ts-check
'use strict';

// Text on every background of the settings page is readable, worked out from the colours in options.css

const { test, expect } = require( '@playwright/test' );
const { Read, SCRIPT_GLOBALS } = require( './helpers' );

const css = Read( 'options.css' );

/** A token's colour as [ r, g, b, alpha ], from #rrggbb or rgba( r, g, b, a ) @param {string} name */
const Colour = ( name ) =>
{
	const found = css.match( new RegExp( `--${name}: (#[0-9a-f]{6}|rgba\\( *\\d+, *\\d+, *\\d+, *[\\d.]+ *\\));` ) );

	if( !found )
	{
		throw new Error( `--${name} isn't a colour in options.css` );
	}

	const [ , value ] = found;

	if( value.startsWith( '#' ) )
	{
		return [ ...[ 1, 3, 5 ].map( ( i ) => parseInt( value.slice( i, i + 2 ), 16 ) ), 1 ];
	}

	const [ r, g, b, a ] = value.match( /[\d.]+/g ).map( Number );
	return [ r, g, b, a ];
};

/** A see-through colour as it looks over a solid one @param {number[]} top @param {number[]} under */
const Over = ( [ r, g, b, a ], under ) => [ r, g, b ].map( ( v, i ) => v * a + under[ i ] * ( 1 - a ) );

const Luminance = ( /** @type {number[]} */ [ r, g, b ] ) =>
{
	const [ lr, lg, lb ] = [ r, g, b ].map( ( v ) => v / 255 ).map( ( v ) => v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 );
	return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
};

const Contrast = ( /** @type {number[]} */ a, /** @type {number[]} */ b ) =>
{
	const [ light, dark ] = [ Luminance( a ), Luminance( b ) ].sort( ( x, y ) => y - x );
	return ( light + 0.05 ) / ( dark + 0.05 );
};

// White on Steam's lightest blues and greens came out around 2:1. Every text colour on a coloured button or key must
// be readable: 4.5:1, the accessibility guideline for normal text, at both ends of each gradient.
test( 'text on the coloured buttons and keys is readable: at least 4.5:1 on every colour behind it', () =>
{
	const pairs = [
		[ 'text-strong', 'hover-from' ], [ 'text-strong', 'hover-to' ],
		[ 'text-strong', 'recording-from' ], [ 'text-strong', 'recording-to' ],
		[ 'green-text', 'green-from' ], [ 'green-text', 'green-to' ],
		[ 'text-strong', 'green-hover-from' ], [ 'text-strong', 'green-hover-to' ],
	];

	for( const [ text, background ] of pairs )
	{
		expect( Contrast( Colour( text ), Colour( background ) ), `--${text} on --${background}` ).toBeGreaterThanOrEqual( 4.5 );
	}
} );

// The small grey notes, the red and amber messages, the tabs and the resting buttons: each text colour on what it
// sits on. A fill that lets the page through (the blue of a resting button, the red of the unreadable notice) is
// worked out over the background it's on.
test( 'every other text colour on the page is readable on what it sits on', () =>
{
	const bg = Colour( 'bg' );
	const barBg = Colour( 'bg-top' );

	/** [ text, what it sits on, as a name for the failure message ] */
	const pairs = [
		// The page, and the panels (a panel only darkens it, so the page is the harder one)
		[ 'text', bg, 'text on --bg' ], [ 'text-strong', bg, 'text-strong on --bg' ], [ 'muted', bg, 'muted on --bg' ],
		[ 'accent', bg, 'accent (links) on --bg' ], [ 'danger', bg, 'danger on --bg' ], [ 'warning', bg, 'warning on --bg' ],
		// The top bar with the tabs, and the bottom bar with the messages
		[ 'muted', barBg, 'muted (tabs) on --bg-top' ], [ 'accent', barBg, 'accent (open tab) on --bg-top' ],
		[ 'text', barBg, 'text (messages) on --bg-top' ], [ 'danger', barBg, 'danger (errors) on --bg-top' ],
		// Keys and the cooldown's text box colour
		[ 'text-strong', Colour( 'key-bg' ), 'text-strong on --key-bg' ], [ 'text', Colour( 'key-bg' ), 'text on --key-bg' ],
		[ 'text-strong', Colour( 'key-top' ), 'text-strong on --key-top' ],
		[ 'text-strong', Colour( 'key-hover-top' ), 'text-strong on --key-hover-top' ],
		[ 'text-strong', Colour( 'key-hover-bottom' ), 'text-strong on --key-hover-bottom' ],
		// Resting buttons, a key that is off, and the unreadable notice
		[ 'accent', Over( Colour( 'accent-dim' ), bg ), 'accent on --accent-dim (a resting button)' ],
		[ 'text-strong', Over( Colour( 'accent-dim' ), bg ), 'text-strong on --accent-dim (an off key under the mouse)' ],
		[ 'danger', Over( Colour( 'danger-dim' ), bg ), 'danger on --danger-dim (the unreadable notice)' ],
		[ 'muted', Over( Colour( 'notice' ), bg ), 'muted on --notice (small print in the welcome)' ],
		// Reset waiting for its second click
		[ 'bg', Colour( 'warning' ), 'bg on --warning (Reset asking again)' ],
	];

	for( const [ text, background, name ] of pairs )
	{
		// A token read straight from the CSS has its alpha as a fourth number: put it over the page. One already worked
		// out has three.
		const solid = background.length === 4 ? Over( background, bg ) : background;

		expect( Contrast( Colour( text ), solid ), name ).toBeGreaterThanOrEqual( 4.5 );
	}
} );

// Every colour is a token in :root, so restyling the page is a change in one place
test( 'no colour is written out anywhere in options.css except in the :root tokens', () =>
{
	const rest = css.slice( css.indexOf( '}' ) + 1 ).replace( /\/\*[\s\S]*?\*\//g, '' );

	expect( css.trimStart().startsWith( '/*' ) || css.includes( ':root {' ), 'the tokens are first' ).toBe( true );
	expect( rest.match( /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi ) ?? [] ).toEqual( [] );
} );

// Spacing is a small scale of tokens too. Only hairlines (1px, 2px) and the welcome's 36px that makes room for its close
// button are written out; calc() lines work from tokens, and the status line's room above it is --status-reach.
test( 'padding, margins and gaps in options.css use the --space tokens, apart from a few hairlines', () =>
{
	const rest = css.slice( css.indexOf( '}' ) + 1 ).replace( /\/\*[\s\S]*?\*\//g, '' );
	const spacing = rest.split( '\n' ).filter( ( line ) => /^\s*(padding|margin|gap)[a-z-]*:/.test( line ) && !line.includes( 'calc' ) );
	const stray = spacing.flatMap( ( line ) => [ ...line.matchAll( /(?<![\w.-])(\d+)px\b/g ) ].map( ( found ) => Number( found[ 1 ] ) ) ).filter( ( px ) => ![ 1, 2, 36 ].includes( px ) );

	expect( spacing.length ).toBeGreaterThan( 10 );
	expect( stray ).toEqual( [] );
	expect( css ).toMatch( /--space-1: 4px;[\s\S]*--space-4: 16px;/ );
} );

// Font sizes are tokens too, so the type scale is one list
test( 'every font size in options.css is a --font token from :root', () =>
{
	const rest = css.slice( css.indexOf( '}' ) + 1 ).replace( /\/\*[\s\S]*?\*\//g, '' );
	const sizes = rest.match( /font-size:[^;]+;/g ) ?? [];

	expect( sizes.length ).toBeGreaterThan( 0 );
	expect( sizes.filter( ( size ) => !/^font-size: var\(--font-[a-z]+\);$/.test( size ) ) ).toEqual( [] );

	// The font shorthand carries a size too: it has to be a token, or `inherit`
	const shorthands = rest.match( /(?<![-\w])font:[^;]+;/g ) ?? [];

	expect( shorthands.length ).toBeGreaterThan( 0 );
	expect( shorthands.filter( ( font ) => font !== 'font: inherit;' && !/^font: var\(--font-[a-z]+\)\//.test( font ) ) ).toEqual( [] );
} );

// The press flash is a ring on someone else's page, so a light page matters as much as a dark one: the dark edge around
// it is what shows it there, and the ring has to stand out from that edge (3:1, the guideline for shapes)
test( 'the press flash colours stand out from the dark edge around them', () =>
{
	const { ok, nothingDone } = SCRIPT_GLOBALS.DecidePress.FLASH;
	const Rgb = ( /** @type {string} */ hex ) => [ 1, 3, 5 ].map( ( i ) => parseInt( hex.slice( i, i + 2 ), 16 ) );

	for( const [ name, colour ] of Object.entries( { ok, nothingDone } ) )
	{
		expect( Contrast( Rgb( colour ), [ 0, 0, 0 ] ), name ).toBeGreaterThanOrEqual( 3 );
	}
} );

// A resting blue button's tint sits on a solid copy of the page colour (tests/options-settings.spec.js checks it is drawn)
test( 'the blue buttons are painted over a solid page colour', () =>
{
	expect( css ).toMatch( /\.btn-steam,\s*\.btn-github \{[^}]*background: linear-gradient\(var\(--accent-dim\), var\(--accent-dim\)\), var\(--bg\);/ );
} );
