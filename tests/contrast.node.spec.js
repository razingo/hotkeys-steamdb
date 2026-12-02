// @ts-check
'use strict';

// Text on the coloured buttons and keys is readable, worked out from the colours in options.css

const { test, expect } = require( '@playwright/test' );
const { Read } = require( './helpers' );

// White on Steam's lightest blues and greens came out around 2:1. Every text colour on a coloured button or key must
// be readable: 4.5:1, the accessibility guideline for normal text, at both ends of each gradient.
test( 'text on the coloured buttons and keys is readable: at least 4.5:1 on every colour behind it', () =>
{
	const css = Read( 'options.css' );
	const Colour = ( name ) => css.match( new RegExp( `--${name}: (#[0-9a-f]{6});` ) )[ 1 ];
	const Luminance = ( hex ) =>
	{
		const [ r, g, b ] = [ 1, 3, 5 ].map( ( i ) => parseInt( hex.slice( i, i + 2 ), 16 ) / 255 ).map( ( v ) => v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 );
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const Contrast = ( a, b ) =>
	{
		const [ light, dark ] = [ Luminance( a ), Luminance( b ) ].sort( ( x, y ) => y - x );
		return ( light + 0.05 ) / ( dark + 0.05 );
	};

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

// Every colour is a token in :root, so restyling the page is a change in one place
test( 'no colour is written out anywhere in options.css except in the :root tokens', () =>
{
	const css = Read( 'options.css' );
	const rest = css.slice( css.indexOf( '}' ) + 1 ).replace( /\/\*[\s\S]*?\*\//g, '' );

	expect( css.trimStart().startsWith( '/*' ) || css.includes( ':root {' ), 'the tokens are first' ).toBe( true );
	expect( rest.match( /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi ) ?? [] ).toEqual( [] );
} );