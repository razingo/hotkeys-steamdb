// @ts-check
'use strict';

// What the mock pages in tests/pages/ count: clicks on their buttons by name, the keys that reached the page itself
// (not kept from it by the extension), and the messages content.js sent to background.js

const Clicks = ( page ) => page.evaluate( () => window.clicks );
const KeysSeenByPage = ( page ) => page.evaluate( () => window.keysSeenByPage );
const SentMessages = ( page ) => page.evaluate( () => window.__sentMessages );

/** What was recorded for the About tab's bug report details: "<action> <result>" for each shortcut press, oldest first */
const KeyResults = ( page ) => page.evaluate( () => ( window.__storage.local.recentKeys ?? [] ).map( ( record ) => `${record.action} ${record.result}` ) );

module.exports = { Clicks, KeysSeenByPage, SentMessages, KeyResults };
