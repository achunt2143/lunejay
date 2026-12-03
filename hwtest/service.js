// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

/*
	org.webosports.service.hwtest: the hardware test suite on the luna bus.

	The launcher (run-js-service) requires this directory, as it has a
	package.json, and calls run(). The tests and the device actions are the
	engine's (engine/hwtest.js), shared with the luneos-hwtest command, so the
	app and a shell run exactly the same checks.

	  getCatalog {}                      groups, tests (no commands), last results
	  getResults {}                      last result of every test
	  runTest {id}                       one test, even a risky one
	  run {select, includeRisky, subscribe:true}
	                                     select: "all", a group, or ids "a,b"; the
	                                     results arrive one by one, then done:true
	  setResult {id, status, note}       a person's verdict on a manual test
	  action {name, params}              vibrate, tone, mic, torch, display,
	                                     backlight, screenshot, inputDevices
	  watchInput {name, subscribe:true}  key events of an input device by name
	                                     (gpio_keys for the hardware buttons)
	  info / quit                        for the installer
*/

const fs = require('fs');
const engine = require('./engine/hwtest');

const NAME = 'org.webosports.service.hwtest';
const IDLE_MS = 120000;

const KEY_NAMES = {
	114: 'volume down', 115: 'volume up', 116: 'power', 102: 'home', 158: 'back', 139: 'menu', 217: 'search',
	212: 'camera', 528: 'focus', 766: 'assistant'
};

const EV_KEY = 1;

function publicTest(t) {
	return {id: t.id, group: t.group, title: t.title, kind: t.kind, risk: t.risk || 'none', how: t.how || '',
		expect: t.expectText || '', known: t.known || '', open: t.open || '', openLabel: t.openLabel || t.open || ''};
}

function start({palmbus, exit = code => process.exit(code), log = console, idleMs = IDLE_MS} = {}) {
	const handle = new palmbus.Handle(NAME);
	const runner = engine.createRunner();
	const catalog = runner.catalog;
	const subscriptions = new Map();
	let inflight = 0, idle = null, running = null;

	function touch() {
		if (idle) { clearTimeout(idle); idle = null; }
		if (!idleMs || inflight > 0 || subscriptions.size > 0) { return; }
		idle = setTimeout(() => {
			idle = null;
			if (inflight > 0 || subscriptions.size > 0) { return; }
			log.log(NAME + ': idle, exiting');
			try { if (typeof handle.unregister === 'function') { handle.unregister(); } } catch (e) { /* going anyway */ }
			setTimeout(() => exit(0), 50);
		}, idleMs);
	}

	/* A method is async (params, ctx) => reply object. ctx.push() sends further replies to a subscriber. */
	const methods = {
		async getCatalog() {
			return {groups: catalog.groups, tests: catalog.tests.map(publicTest), results: engine.readResults()};
		},
		async getResults() { return {results: engine.readResults()}; },

		async runTest({id}) {
			const t = catalog.tests.find(x => x.id === id);
			if (!t) { throw Object.assign(new Error('unknown test ' + id), {code: 'NOT_FOUND'}); }
			const r = await runner.runTest(t);
			engine.saveResult(r);
			return {result: r};
		},

		async run({select = 'all', includeRisky = false, subscribe = false} = {}, ctx) {
			if (running) { throw Object.assign(new Error('a run is already in progress (' + running + ')'), {code: 'BUSY'}); }
			const tests = runner.select(select, {includeRisky});
			if (!subscribe) {
				running = select;
				try {
					const results = await runner.run(select, {includeRisky});
					return {results, summary: engine.summarize(results)};
				} finally { running = null; }
			}
			ctx.reply({count: tests.length, subscribed: true});
			running = select;
			let cancelled = false;
			ctx.onCancel(() => { cancelled = true; });
			const results = [];
			try {
				for (const t of tests) {
					if (cancelled) { break; }
					const r = await runner.runTest(t);
					engine.saveResult(r);
					results.push(r);
					ctx.push({result: r});
				}
				ctx.push({done: true, cancelled, summary: engine.summarize(results)});
			} finally { running = null; }
			return null;
		},

		async setResult({id, status, note}) {
			if (!catalog.tests.some(t => t.id === id)) { throw Object.assign(new Error('unknown test ' + id), {code: 'NOT_FOUND'}); }
			if (!['pass', 'fail', 'warn', 'skip'].includes(status)) { throw Object.assign(new Error('status must be pass, fail, warn or skip'), {code: 'BAD_ARGS'}); }
			engine.saveResult({id, status, value: null, detail: note || 'by hand', note: note || null, at: new Date().toISOString()});
			return {};
		},

		async action({name, params}) {
			return engine.action(name, params);
		},

		async watchInput({name = 'gpio_keys'} = {}, ctx) {
			const {devices} = await engine.action('inputDevices');
			const dev = devices.find(d => d.name === name);
			if (!dev) { throw Object.assign(new Error('no input device named ' + name), {code: 'NOT_FOUND'}); }
			ctx.reply({device: dev.event, name, subscribed: true});
			const stream = fs.createReadStream(dev.event, {highWaterMark: 24 * 16});
			let rest = Buffer.alloc(0);
			stream.on('data', chunk => {
				rest = Buffer.concat([rest, chunk]);
				while (rest.length >= 24) {
					const type = rest.readUInt16LE(16), code = rest.readUInt16LE(18), value = rest.readInt32LE(20);
					rest = rest.slice(24);
					if (type === EV_KEY && value !== 2) {
						ctx.push({key: KEY_NAMES[code] || ('key ' + code), code, down: value === 1});
					}
				}
			});
			stream.on('error', e => ctx.push({returnValue: false, errorText: e.message}));
			// stays open until the subscriber cancels
			return new Promise(resolve => ctx.onCancel(() => { stream.destroy(); resolve(null); }));
		}
	};

	function dispatch(msg) {
		inflight++;
		touch();
		let method = '?', key = null, cancelled = false, onCancel = null, replied = false;
		const send = obj => {
			try { msg.respond(JSON.stringify(obj)); } catch (e) { log.error(NAME + ': respond failed: ' + e.message); }
		};
		const done = () => { inflight--; touch(); };
		const ctx = {
			reply(obj) { if (!replied) { replied = true; send(Object.assign({returnValue: true}, obj)); } },
			push(obj) { if (!cancelled) { send(Object.assign({returnValue: true}, obj)); } },
			onCancel(fn) { onCancel = fn; }
		};
		let params = {};
		try {
			method = String(msg.method());
			if (method === 'info') { send({returnValue: true, id: NAME, methods: Object.keys(methods).concat(['info', 'quit'])}); done(); return; }
			if (method === 'quit') {
				send({returnValue: true, status: 'quitting'});
				done();
				// give the name back to the hub first, or it keeps routing calls to a process that is going away
				setTimeout(() => {
					try { if (typeof handle.unregister === 'function') { handle.unregister(); } } catch (e) { /* going anyway */ }
					exit(0);
					setTimeout(() => process.kill(process.pid, 'SIGKILL'), 2000).unref();
				}, 200);
				return;
			}
			if (!Object.prototype.hasOwnProperty.call(methods, method)) { throw Object.assign(new Error('unknown method ' + method), {code: 'NOT_SUPPORTED'}); }
			params = JSON.parse(String(msg.payload()) || '{}') || {};
			if (params.subscribe === true) {
				try { key = String(msg.uniqueToken()); } catch (e) { key = null; }
				if (key !== null) {
					subscriptions.set(key, () => { cancelled = true; if (onCancel) { try { onCancel(); } catch (e) { /* closing */ } } });
					try { handle.subscriptionAdd(key, msg); } catch (e) { log.error(NAME + ': subscriptionAdd failed: ' + e.message); }
				}
			}
		} catch (e) {
			send({returnValue: false, errorCode: e.code || 'BAD_ARGS', errorText: e.message});
			done();
			return;
		}
		methods[method](params, ctx).then(out => {
			if (out !== null && out !== undefined && !replied) { ctx.reply(out); }
			else if (!replied && !cancelled) { ctx.reply({}); }
		}, e => {
			if (!cancelled) { send({returnValue: false, errorCode: e.code || 'FAILED', errorText: e.message}); }
		}).then(() => {
			if (key !== null) { subscriptions.delete(key); }
			done();
		});
	}

	for (const m of Object.keys(methods).concat(['info', 'quit'])) { handle.registerMethod('/', m); }
	handle.addListener('request', dispatch);
	handle.addListener('cancel', msg => {
		let k = null;
		try { k = String(msg.uniqueToken()); } catch (e) { k = null; }
		if (k !== null && subscriptions.has(k)) { subscriptions.get(k)(); subscriptions.delete(k); touch(); }
	});
	touch();
	log.log(NAME + ': up (node ' + process.version + ', ' + catalog.tests.length + ' tests)');
	return {handle, methods};
}

function run() {
	if (running) { return running; }
	process.title = NAME;
	running = start({palmbus: require('palmbus')});
	return running;
}
let running = null;

module.exports = {start, run, NAME};

if (require.main === module) { run(); }
