// @ts-check
'use strict';

// Needs: NormalizeSettings, SameSettings, CloneDefaults, ErrorText, KEY_RESULT_KINDS, PlainText, ExtApi and LOG_PREFIX from shared.js
//
// Everything kept in extension storage: the settings (SettingsStore) and the last few shortcut presses for bug reports
// (KeyLog). Used by content.js, options.js and diagnostics.js. Loaded after shared.js. Both go through Changed, so a
// change is one read, one edit and one write, in turn, and only written if it changed something.
//
// Settings are stored under "settings" in storage.sync, or storage.local when the user turns sync off. That choice
// is stored as "syncSettings" in storage.local.
//
// Only KeyLog and SettingsStore are shared. Everything else stays inside, because in Firefox all content scripts
// share one global space.

var { KeyLog, SettingsStore } = ( () =>
{
	/**
	 * Runs storage changes one after another: each read, change and write finishes before the next one reads, so two
	 * changes close together can't both start from the same old value and lose one. Each store keeps its own. A failed
	 * change rejects for its caller and doesn't stop the ones after it.
	 * Only within one page: the popup and a settings tab each have their own, but every change re-reads right before
	 * it writes, so they'd have to land within the same moment to overlap. Not worth asking background.js every time.
	 * @returns {<T>( task: () => Promise<T> ) => Promise<T>}
	 */
	const InTurn = () =>
	{
		/** @type {Promise<unknown>} */
		let queue = Promise.resolve();

		return ( task ) =>
		{
			const run = queue.then( task );
			queue = run.catch( () => {} );
			return run;
		};
	};

	/**
	 * One read, change and write against storage, in turn (see InTurn): read gives what's stored now, edit gives what
	 * it should become, and write is only called when that isn't the same (same( before, after )). Skipping writes that
	 * change nothing keeps well clear of the browser's limit on how often sync may be written, and means no other tab
	 * is woken for nothing. Gives back whether anything was written.
	 * @template T
	 * @param {( task: () => Promise<boolean> ) => Promise<boolean>} turn
	 * @param {{read: () => Promise<T>, edit: ( before: T ) => T, same: ( before: T, after: T ) => boolean, write: ( after: T ) => Promise<void>}} steps
	 * @returns {Promise<boolean>}
	 */
	const Changed = ( turn, { read, edit, same, write } ) => turn( async() =>
	{
		const before = await read();
		const after = edit( before );

		if( same( before, after ) )
		{
			return false;
		}

		await write( after );
		return true;
	} );

	/**
	 * The last few shortcut presses and what became of each, for bug reports. Kept in this browser's local extension
	 * storage, never synced, and never with links or game ids: only when, which site, which action and the result
	 * ("done" or a short reason). The settings page's About tab copies them out.
	 *
	 * Start( { action, site } ) begins one press and gives back its record: record( result ) writes it (and one quiet
	 * console line, shown with the console's "Verbose" level), settle( result ) corrects it later. read() and clear()
	 * are for the About tab.
	 *
	 * One press is one record. When something fails after the press was sent (no answer from the extension, or Steam's
	 * page couldn't do it), that same record is settled with the reason instead of a second one being added. A run of
	 * shortcut keys pressed while typing in a text box becomes one "typing" record, so typing a search can't push the
	 * press you want to report out of the list.
	 * layout, why and lang are for the bug report and only there when known: where on the page it happened (popup, game-page,
	 * list-row, box, capsule or tile), which part was missing when the page couldn't do it, and the page's language.
	 * @typedef {{id: string, time: string, site: 'steam'|'steamdb', action: string, result: string, layout?: string, why?: string, lang?: string}} KeyRecord
	 *   result is one of the names in KEY_RESULT_KINDS (shared.js)
	 */
	const KeyLog = ( () =>
	{
		const KEY = 'recentKeys';
		const MAX = 10;

		// Results that say the same thing every time, so a run of them on one site is one record: the first, saying
		// when the run started. Typing a search can't push out the press you wanted to report. For not-here the key
		// matters (W, E and R on a SteamDB popup without the SteamDB extension are three different questions), so its runs
		// are per key too. Which results those are is in KEY_RESULT_KINDS (shared.js).
		const Collapsing = ( kind ) => new Set( Object.keys( KEY_RESULT_KINDS ).filter( ( result ) => KEY_RESULT_KINDS[ result ].run === kind ) );
		const RUNS_PER_KEY = Collapsing( 'site-and-key' );
		const RUNS = new Set( [ ...Collapsing( 'site' ), ...RUNS_PER_KEY ] );

		/**
		 * The list after adding a record. A record that only continues a run leaves the list as it was, the very same
		 * list, so add can tell there's nothing to write.
		 * @param {KeyRecord[]} recent @param {KeyRecord} record @returns {KeyRecord[]}
		 */
		const AddTo = ( recent, record ) =>
		{
			const last = recent.at( -1 );

			const sameKey = !RUNS_PER_KEY.has( record.result ) || last?.action === record.action;

			if( RUNS.has( record.result ) && last?.result === record.result && last.site === record.site && sameKey )
			{
				return recent;
			}

			return [ ...recent, record ].slice( -MAX );
		};

		/**
		 * The list after settling one record with what finally happened. Gone already (pushed out): the very same list,
		 * so nothing is written.
		 * @param {KeyRecord[]} recent @param {string} id @param {string} result @param {string} [why] @returns {KeyRecord[]}
		 */
		const SettleIn = ( recent, id, result, why ) => recent.some( ( record ) => record.id === id )
			? recent.map( ( record ) => record.id === id ? { ...WithoutWhy( record ), result, ...( KnownWord( why ) && { why } ) } : record )
			: recent;

		// The extras are short plain words: layouts and reasons are lower-case words with dashes, a language is a code such as pl
		// or pt-BR. Anything else is left out, so a page's own text (the language comes from the page) can't reach the report.
		const KnownWord = ( word ) => typeof word === 'string' && /^[a-z][a-z-]{0,31}$/.test( word );
		const KnownLang = ( lang ) => typeof lang === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test( lang );
		/** @param {KeyRecord} record @returns {KeyRecord} */
		const WithoutWhy = ( record ) =>
		{
			const { why, ...rest } = record;
			return rest;
		};

		// One change at a time, so a press and its late failure can't overwrite each other
		const inTurn = InTurn();

		/** @returns {Promise<KeyRecord[]>} oldest first */
		const read = async() =>
		{
			const stored = ( await ExtApi.storage.local.get( KEY ) )[ KEY ];

			// Storage is only trusted for what it should hold: a list of records with short plain text (PlainText, shared.js)
			// in every field the report prints. Anything else is left out, so one bad value can't stop the log or add a fake
			// line to the bug report.
			return Array.isArray( stored )
				? stored.filter( ( record ) => record && [ 'time', 'site', 'action', 'result' ].every( ( field ) => PlainText( record[ field ] ) ) )
					.map( ( { layout, why, lang, ...record } ) => ( { ...record, ...( KnownWord( layout ) && { layout } ), ...( KnownWord( why ) && { why } ), ...( KnownLang( lang ) && { lang } ) } ) )
				: [];
		};

		/**
		 * Applies one change in turn, after the ones before it have landed, and writes only if the list changed. A record
		 * that only continues a run, or settles one that's gone, gives back the same list, so nothing is written and no
		 * other tab is woken.
		 */
		const Change = ( change ) => Changed( inTurn, {
			read,
			edit: change,
			same: ( before, after ) => before === after,
			write: ( after ) => ExtApi.storage.local.set( { [ KEY ]: after } ),
		} ).catch( () =>
		{
			// In a tab left open while the extension updated, storage can't be reached. Not worth more than this.
		} );

		/** @param {KeyRecord} record */
		const add = ( record ) => Change( ( recent ) => AddTo( recent, record ) );

		/** @param {string} id @param {string} result @param {string} [why] */
		const settle = ( id, result, why ) => Change( ( recent ) => SettleIn( recent, id, result, why ) );

		/**
		 * Begins one press that was one of your shortcuts. record( result ) says what became of it: "done", or why
		 * nothing happened. settle( result ) is for an answer that comes back after it was recorded: the same record
		 * gets it, found by its id (PageBridge.NewPressId makes them). Both give back a promise that's done once the
		 * change is stored.
		 * layout and lang say where on the page it happened and the page's language, for the bug report; why goes with
		 * record and settle.
		 * @param {{id: string, action: string, site: 'steam'|'steamdb', layout?: string, lang?: string}} press
		 */
		const Start = ( { id, action, site, layout, lang } ) =>
		{
			// In a private window nothing is kept: Chrome shares the extension's storage with your normal windows, so the
			// presses would stay after the window closed. The console still says what happened.
			const keep = !ExtApi.extension?.inIncognitoContext;

			return {
				id,
				record: async( result, why ) =>
				{
					console.debug( `${LOG_PREFIX} ${action} on ${site}: ${result}${why ? ` (${why})` : ''}` );
					return keep && add( { id, time: new Date().toISOString(), site, action, result, ...( KnownWord( layout ) && { layout } ), ...( KnownWord( why ) && { why } ), ...( KnownLang( lang ) && { lang } ) } );
				},
				settle: async( result, why ) =>
				{
					console.debug( `${LOG_PREFIX} ${action}: ${result}${why ? ` (${why})` : ''} after all` );
					return keep && settle( id, result, why );
				},
			};
		};

		const clear = () => inTurn( () => ExtApi.storage.local.remove( KEY ) );

		return { Start, read, clear };
	} )();

	/**
	 * The settings store: the only thing that reads or writes settings. content.js, options.js and diagnostics.js talk to it,
	 * nothing else keeps its own copy as the truth.
	 *
	 * - read(): the settings, whether sync is on and where a new install's wait stands (see below), straight from
	 *   storage; throws if they can't be read (for diagnostics)
	 * - update( change ): reads what's stored now, lets change edit it, and writes it back only if something changed.
	 *   Never writes after a failed read, so a read error can't replace your settings with the defaults.
	 * - watch( callback ): calls back now and after every change with the newest settings, whether sync is on and the wait.
	 *   When reading fails, it hands over the defaults plus why the read failed; a caller that acts on the settings (content.js) turns the keys off then, since the defaults aren't yours.
	 * - setSync( on, keep ): turns sync on or off, see below
	 * - useDefaultsHere(): when the synced settings can't be read, turns sync off here and starts from this browser's own
	 *   earlier settings, or the defaults
	 *
	 * A new install waits for its synced settings. Browser sync can take minutes to bring them from your other computers,
	 * and until then the sync area is empty. A change made meanwhile used to fill in the defaults around it and upload all
	 * of that over your own settings everywhere. So background.js notes when it was installed (syncWaitSince, in
	 * storage.local), and while the sync switch has never been set (syncSettings missing) the install is waiting:
	 * - 'waiting': nothing synced yet. Changes stay in this browser (storage.local) and sync is left alone. After
	 *   WAIT_MS with nothing arriving there's probably nothing to wait for, so the next change uploads these settings.
	 * - 'conflict': synced settings arrived and differ from the ones changed here. This browser keeps its own until the
	 *   settings page's "which ones do you want to keep?" is answered (setSync( true, keep )).
	 * - '': not waiting. Synced settings that arrive the same, or with nothing changed here, are simply used, and the
	 *   next change goes to sync and sets the switch, which ends the wait for good.
	 * Turning sync on or off sets the switch too, so it also ends the wait.
	 * @typedef {''|'waiting'|'conflict'} SyncWait
	 */
	const SettingsStore = ( () =>
	{
		// Every read-change-write here goes in turn, so two quick changes (two switches flipped one after the other)
		// can't both start from the same settings and undo one another
		const inTurn = InTurn();

		// How long a new install waits for synced settings before its own are uploaded with the next change
		const WAIT_MS = 24 * 60 * 60 * 1000;

		// Whether settings sync between browsers. This choice itself is stored locally, so each browser decides for itself.
		const IsSyncOn = async() => ( await ExtApi.storage.local.get( 'syncSettings' ) ).syncSettings !== false;

		const IsStored = ( settings ) => !!settings && typeof settings === 'object';

		/**
		 * Straight from storage: the settings, whether sync is on, the wait (see above), and for update where a change
		 * goes: to sync or to this browser only, and whether writing it ends the wait. Throws if a read fails; each
		 * caller decides what a failure means.
		 * @returns {Promise<{settings: Settings, syncOn: boolean, syncWait: SyncWait, target: 'sync'|'local', endsWait: boolean}>}
		 */
		const ReadAll = async() =>
		{
			const { syncSettings, syncWaitSince } = await ExtApi.storage.local.get( [ 'syncSettings', 'syncWaitSince' ] );

			if( syncSettings === false )
			{
				const { settings } = await ExtApi.storage.local.get( 'settings' );
				return { settings: NormalizeSettings( settings ), syncOn: false, syncWait: '', target: 'local', endsWait: false };
			}

			const { settings: synced } = await ExtApi.storage.sync.get( 'settings' );

			if( syncSettings !== undefined || typeof syncWaitSince !== 'number' )
			{
				return { settings: NormalizeSettings( synced ), syncOn: true, syncWait: '', target: 'sync', endsWait: false };
			}

			// A new install that hasn't settled on synced settings yet
			const { settings: own } = await ExtApi.storage.local.get( 'settings' );
			const Own = ( syncWait, target ) => ( { settings: NormalizeSettings( own ), syncOn: true, syncWait, target, endsWait: target === 'sync' } );

			if( !IsStored( synced ) )
			{
				return Own( 'waiting', Date.now() - syncWaitSince >= WAIT_MS ? 'sync' : 'local' );
			}

			if( IsStored( own ) && !SameSettings( synced, own ) )
			{
				return Own( 'conflict', 'local' );
			}

			return { settings: NormalizeSettings( synced ), syncOn: true, syncWait: '', target: 'sync', endsWait: true };
		};

		/** @returns {Promise<{settings: Settings, syncOn: boolean, syncWait: SyncWait}>} */
		const Read = async() =>
		{
			const { settings, syncOn, syncWait } = await ReadAll();
			return { settings, syncOn, syncWait };
		};

		/**
		 * change gets a copy of the stored settings to edit, or returns whole new settings (Reset returns the defaults).
		 * Labels count as a change, so re-recording the same key on another keyboard layout still saves the new label.
		 * @param {( settings: Settings ) => Settings|void} change
		 * @returns {Promise<boolean>} whether anything was written
		 */
		const update = ( change ) => Changed( inTurn, {
			read: ReadAll,
			edit: ( before ) =>
			{
				const copy = structuredClone( before.settings );
				return { ...before, settings: NormalizeSettings( change( copy ) ?? copy ) };
			},
			same: ( before, after ) => JSON.stringify( before.settings ) === JSON.stringify( after.settings ),
			// One item called settings. Sync allows 8 KB per item; five shortcuts with their names capped by NormalizeSettings
			// and four other settings come to under 1 KB at most, so there's no need to split it.
			write: async( { settings, target, endsWait } ) =>
			{
				await ExtApi.storage[ target ].set( { settings } );

				// Uploaded first, then the switch is set: the other way round, open tabs would read the empty sync area
				if( endsWait )
				{
					await ExtApi.storage.local.set( { syncSettings: true } );
				}
			},
		} );

		/**
		 * Two changes close together (turning sync on writes to both storage areas) start two reads, which can finish
		 * in either order. Each read is numbered, and an answer older than one already passed on is dropped.
		 * readError is '' when the read worked. Otherwise settings are the defaults and aren't yours, which the settings
		 * page has to say instead of showing them, and syncOn is null if even that couldn't be read.
		 * @param {( settings: Settings, syncOn: boolean|null, readError: string, syncWait: SyncWait ) => void} callback
		 */
		const watch = ( callback ) =>
		{
			let started = 0;
			let delivered = 0;

			const Refresh = async() =>
			{
				const mine = ++started;
				let result;

				try
				{
					result = await Read();
				}
				catch( error )
				{
					console.error( LOG_PREFIX, 'Failed to load settings', error );

					// Whether sync is on may still be readable on its own, and the settings page needs it: turning sync off
					// here is no way out when it's off already. null when that can't be read either.
					const syncOn = await IsSyncOn().catch( () => null );
					result = { settings: CloneDefaults(), syncOn, syncWait: '', readError: ErrorText( error ) };
				}

				if( mine < delivered )
				{
					return;
				}

				delivered = mine;
				callback( result.settings, result.syncOn, result.readError ?? '', result.syncWait );
			};

			// Settings live in sync or local storage depending on the sync switch, so react to both
			ExtApi.storage.onChanged.addListener( ( changes ) =>
			{
				if( changes.settings || changes.syncSettings || changes.syncWaitSince )
				{
					Refresh();
				}
			} );

			Refresh();
		};

		/**
		 * Turns sync on or off, working from what's stored in this browser.
		 *
		 * Off: this browser keeps its current settings, now stored locally. Returns 'kept'.
		 *
		 * On: nothing is overwritten without asking.
		 * - Nothing synced yet: this browser's settings become the synced ones ('uploaded').
		 * - Synced settings are the same as this browser's: sync just turns on ('same').
		 * - They differ: sync stays off and this returns 'conflict', so the settings page can ask which to keep.
		 *   Call again with keep = 'this' (upload this browser's, 'uploaded') or 'synced' (switch to those, 'adopted').
		 *
		 * Turning sync on that fails after uploading rejects with an error marked uploaded: true.
		 * Either way round, the switch is set, which ends a new install's wait.
		 *
		 * @param {boolean} enabled @param {'this'|'synced'} [keep]
		 * @returns {Promise<'kept'|'uploaded'|'same'|'adopted'|'conflict'>}
		 */
		const setSync = ( enabled, keep ) => inTurn( async() =>
		{
			const { settings } = await Read();

			if( !enabled )
			{
				await ExtApi.storage.local.set( { syncSettings: false, settings } );
				return 'kept';
			}

			const { settings: synced } = await ExtApi.storage.sync.get( 'settings' );
			const hasSynced = !!synced && typeof synced === 'object';
			const same = hasSynced && SameSettings( synced, settings );

			if( hasSynced && !same && !keep )
			{
				return 'conflict';
			}

			// Upload first, then switch over. The other way round, open tabs react to the switch and could read
			// the synced settings for a moment before this browser's have arrived there.
			const upload = !hasSynced || keep === 'this';

			if( upload )
			{
				await ExtApi.storage.sync.set( { settings } );
			}

			try
			{
				await ExtApi.storage.local.set( { syncSettings: true } );
			}
			catch( error )
			{
				// Half done: the other browsers may have this one's settings already, so the error says so (uploaded)
				// instead of pretending nothing happened. Not undone: that would be one more write that can fail.
				throw Object.assign( new Error( ErrorText( error ) ), { uploaded: upload } );
			}

			if( upload )
			{
				return 'uploaded';
			}

			return same ? 'same' : 'adopted';
		} );

		/**
		 * For when the synced settings can't be read, and only after you click for it: turns sync off in this browser.
		 * It starts from this browser's own earlier settings, kept from when sync was off before, if they're there and
		 * can be read ('own'), or else from the defaults ('defaults'), stored here. The synced settings aren't touched,
		 * so turning sync back on later finds them again. With sync already off, the settings that can't be read are
		 * this browser's own, so this refuses instead of writing over them.
		 * @returns {Promise<'own'|'defaults'>}
		 */
		const useDefaultsHere = () => inTurn( async() =>
		{
			if( !await IsSyncOn() )
			{
				throw new Error( 'Sync is already off, so these are this browser\'s own settings and they\'re left as they are' );
			}

			const own = ( await ExtApi.storage.local.get( 'settings' ).catch( () => null ) )?.settings;
			const start = IsStored( own ) ? 'own' : 'defaults';

			await ExtApi.storage.local.set( { syncSettings: false, settings: start === 'own' ? NormalizeSettings( own ) : CloneDefaults() } );
			return start;
		} );

		return { read: Read, update, watch, setSync, useDefaultsHere };
	} )();

	return { KeyLog, SettingsStore };
} )();
