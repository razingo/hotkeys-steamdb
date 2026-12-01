const { test } = require( '@playwright/test' );
const { OpenOptionsPage, SettingsWith } = require( './helpers' );
test( 'shot', async( { page } ) =>
{
	await page.setViewportSize( { width: 520, height: 700 } );
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true, steamCooldownMs: 800 } ) } } );
	const box = page.locator( '.toggles' );
	await box.screenshot( { path: 'C:/Users/mefju/AppData/Local/Temp/claude/5669b36d66188fc4/02c159f9-6bac-443b-98b7-10f0497077eb/scratchpad/slider-' + process.env.SHOT + '.png' } );
	await page.locator( '#cooldown' ).hover();
	await box.screenshot( { path: 'C:/Users/mefju/AppData/Local/Temp/claude/5669b36d66188fc4/02c159f9-6bac-443b-98b7-10f0497077eb/scratchpad/slider-' + process.env.SHOT + '-hover.png' } );
} );
