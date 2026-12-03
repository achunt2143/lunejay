#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

/*
	luneos-hwtest: the hardware test suite from a shell.

	  luneos-hwtest list [group]            the catalog
	  luneos-hwtest run [id|group|all] [--risky] [--json]
	  luneos-hwtest report [--json]         the last result of every test
	  luneos-hwtest action <name> ['{"k":v}']
	  luneos-hwtest doc                     the catalog as Markdown (the cookbook's test table)
	  luneos-hwtest open [spec]             start the app, on group:<id>, test:<id>, report or run:<select>

	Exit status of `run`: 0 all pass/warn/skip/manual, 1 if any test failed.
*/

const hw = require('./hwtest');

const COLORS = {pass: '\x1b[32m', warn: '\x1b[33m', fail: '\x1b[31m', error: '\x1b[31m', skip: '\x1b[90m', manual: '\x1b[36m'};
const useColor = process.stdout.isTTY;
const paint = (s, st) => (useColor && COLORS[st] ? COLORS[st] + s + '\x1b[0m' : s);

function pad(s, n) { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }

function printResult(r, test) {
	const known = r.known ? '  [known: ' + r.known + ']' : '';
	console.log(paint(pad(r.status.toUpperCase(), 6), r.status) + ' ' + pad(r.id, 24) + ' ' + pad(test ? test.title : '', 34) + ' ' + (r.detail || '') + known);
}

async function main(argv) {
	const args = argv.filter(a => !a.startsWith('--'));
	const flags = new Set(argv.filter(a => a.startsWith('--')));
	const cmd = args[0] || 'help';
	const runner = hw.createRunner();
	const {catalog} = runner;

	if (cmd === 'list') {
		const g = args[1];
		for (const t of catalog.tests.filter(t => !g || t.group === g)) {
			console.log(pad(t.id, 24) + ' ' + pad(t.kind, 7) + ' ' + pad(t.risk || '', 8) + ' ' + t.title);
		}
		return 0;
	}

	if (cmd === 'run') {
		const sel = args[1] || 'all';
		const byId = new Map(catalog.tests.map(t => [t.id, t]));
		const results = await runner.run(sel, {includeRisky: flags.has('--risky')}, r => {
			if (!flags.has('--json')) { printResult(r, byId.get(r.id)); }
		});
		const sum = hw.summarize(results);
		if (flags.has('--json')) { console.log(JSON.stringify({summary: sum, results}, null, 1)); }
		else {
			console.log('\n' + results.length + ' tests: ' + Object.keys(sum).filter(k => sum[k]).map(k => sum[k] + ' ' + k).join(', '));
		}
		return sum.fail || sum.error ? 1 : 0;
	}

	if (cmd === 'report') {
		const all = hw.readResults();
		if (flags.has('--json')) { console.log(JSON.stringify(all, null, 1)); return 0; }
		for (const t of catalog.tests) {
			const r = all[t.id];
			if (r) { printResult(Object.assign({id: t.id}, r), t); }
			else { console.log(pad('-', 6) + ' ' + pad(t.id, 24) + ' ' + t.title + '  (not run)'); }
		}
		return 0;
	}

	if (cmd === 'action') {
		let params = {};
		try { params = args[2] ? JSON.parse(args[2]) : {}; } catch (e) { console.error('params must be JSON'); return 2; }
		console.log(JSON.stringify(await hw.action(args[1], params), null, 1));
		return 0;
	}

	if (cmd === 'open') {
		const spec = args[1] || '';
		// an instance that is already running would never see the new page: close it first
		await hw.sh('for p in $(pidof qml-runner); do tr "\\0" " " < /proc/$p/cmdline | grep -q org.webosports.app.hwtest && kill $p; done; sleep 1');
		const params = spec ? {page: spec} : {};
		const r = await hw.luna('luna://com.webos.service.applicationmanager/launch', {id: 'org.webosports.app.hwtest', params});
		console.log(r.json ? JSON.stringify(r.json) : r.stderr);
		return r.json && r.json.returnValue ? 0 : 1;
	}

	if (cmd === 'doc') {
		const groups = new Map(catalog.groups.map(g => [g.id, g]));
		for (const g of catalog.groups) {
			console.log('\n### ' + g.title + '\n');
			console.log('| Test | Kind | How it is tested | Expect | Known |');
			console.log('|---|---|---|---|---|');
			for (const t of catalog.tests.filter(t => t.group === g.id)) {
				const how = (t.how || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
				const known = (t.known || '').replace(/\|/g, '\\|');
				console.log('| `' + t.id + '` ' + t.title + ' | ' + t.kind + (t.risk && t.risk !== 'none' ? ' (' + t.risk + ')' : '') + ' | ' + how + ' | ' + (t.expectText || '') + ' | ' + known + ' |');
			}
		}
		void groups;
		return 0;
	}

	console.log('usage: luneos-hwtest list [group] | run [id|group|all] [--risky] [--json] | report [--json] | action <name> [json] | open [spec] | doc');
	return cmd === 'help' ? 0 : 2;
}

main(process.argv.slice(2)).then(code => process.exit(code), e => { console.error(e && e.stack || e); process.exit(3); });
