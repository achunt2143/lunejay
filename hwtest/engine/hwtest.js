// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

/*
	hwtest engine: runs the tests of catalog/tests.js and the few device
	actions (vibrate, tone, mic, ...) that the interactive pages need.

	One engine, three front ends: the command line (engine/cli.js, also
	installed as /usr/bin/luneos-hwtest), the Luna service
	(org.webosports.service.hwtest) and, through that, the QML app.

	A test is data, see catalog/tests.js:
	  run:    { type: 'shell', cmd }            sh -c, stdout is judged
	          { type: 'luna', uri, payload }    luna-send, the JSON reply is judged
	          { type: 'probe', probe }          shared probe, run once per run
	  expect: { exit, regex, notRegex, empty, json: [...], num: {...} }
	  evaluate(out): optional JS escape hatch for what data cannot say
	A failing test with a `known` note is a known defect, not a regression.
*/

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const STATE_DIR = process.env.HWTEST_STATE || '/var/lib/hwtest';
const RESULTS_FILE = path.join(STATE_DIR, 'results.json');

const ENV = Object.assign({}, process.env, {
	PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
	XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '/run/user/0',
	LC_ALL: 'C',
	HWTEST_ROOT: ROOT,
	HWTEST_TOOLS: path.join(ROOT, 'tools'),
	HWTEST_PROBES: path.join(ROOT, 'probes')
});

function loadCatalog() {
	const file = path.join(ROOT, 'catalog', 'tests.js');
	delete require.cache[require.resolve(file)];
	return require(file);
}

function quote(s) {
	return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

/* sh -c cmd, with a deadline. The whole process group is killed on timeout. */
function sh(cmd, {timeoutMs = 15000, env} = {}) {
	return new Promise(resolve => {
		const t0 = Date.now();
		let stdout = '', stderr = '', timedOut = false, done = false;
		const child = cp.spawn('/bin/sh', ['-c', cmd], {
			env: Object.assign({}, ENV, env || {}), stdio: ['ignore', 'pipe', 'pipe'], detached: true
		});
		const cap = (buf, add) => (buf.length > 200000 ? buf : buf + add);
		child.stdout.on('data', d => { stdout = cap(stdout, d.toString('utf8')); });
		child.stderr.on('data', d => { stderr = cap(stderr, d.toString('utf8')); });
		const timer = setTimeout(() => {
			timedOut = true;
			try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { /* gone */ }
		}, timeoutMs);
		const finish = code => {
			if (done) { return; }
			done = true;
			clearTimeout(timer);
			resolve({code: timedOut ? 124 : code, stdout, stderr, ms: Date.now() - t0, timedOut});
		};
		child.on('error', () => finish(127));
		child.on('close', code => finish(code === null ? 137 : code));
	});
}

async function luna(uri, payload, timeoutMs = 15000) {
	const out = await sh('luna-send -n 1 -f ' + quote(uri) + ' ' + quote(JSON.stringify(payload || {})), {timeoutMs});
	let json = null;
	try { json = JSON.parse(out.stdout); } catch (e) { /* not JSON */ }
	return Object.assign(out, {json});
}

function getPath(obj, p) {
	return String(p).split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
}

function firstLine(s, n = 160) {
	const l = String(s || '').split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
	return l.length > n ? l.slice(0, n - 1) + '…' : l;
}

/* A number to judge: bounds are inclusive, min/max fail, warnMin/warnMax warn. */
function judgeNumber(v, spec, fails, warns, unit) {
	const u = unit ? ' ' + unit : '';
	if (typeof v !== 'number' || Number.isNaN(v)) { fails.push('no number'); return; }
	if (spec.min !== undefined && v < spec.min) { fails.push(v + u + ' < ' + spec.min); }
	else if (spec.max !== undefined && v > spec.max) { fails.push(v + u + ' > ' + spec.max); }
	else if (spec.warnMin !== undefined && v < spec.warnMin) { warns.push(v + u + ' < ' + spec.warnMin); }
	else if (spec.warnMax !== undefined && v > spec.warnMax) { warns.push(v + u + ' > ' + spec.warnMax); }
}

/* Judge one command result against test.expect. Returns {status, value, detail}. */
function judge(test, out) {
	const e = test.expect || {};
	const fails = [], warns = [];
	let value;
	const stdout = (out.stdout || '').trim();
	let json = out.json || null;
	if (!json && stdout[0] === '{') { try { json = JSON.parse(stdout); } catch (x) { json = null; } }

	if (out.timedOut) { fails.push('timed out'); }
	if (test.run.type === 'shell' && !e.ignoreExit && out.code !== (e.exit === undefined ? 0 : e.exit) && !out.timedOut) {
		fails.push('exit ' + out.code);
	}
	if (e.empty && stdout !== '') { fails.push('not empty: ' + firstLine(stdout, 80)); }
	if (e.regex) {
		const m = new RegExp(e.regex, 'm').exec(stdout);
		if (!m) { fails.push('no match /' + e.regex + '/'); }
		else if (m[1] !== undefined) { value = m[1]; }
	}
	// a failure that is only a warning when the output says so (e.g. systemd "starting")
	if (e.warnRegex && fails.length && new RegExp(e.warnRegex, 'm').test(stdout)) {
		warns.push(firstLine(stdout, 60)); fails.length = 0;
	}
	if (e.notRegex && new RegExp(e.notRegex, 'm').test(stdout)) { fails.push('matches /' + e.notRegex + '/'); }
	if (e.num) {
		const m = new RegExp(e.num.re || '(-?[0-9.]+)', 'm').exec(stdout);
		const v = m ? parseFloat(m[1]) : NaN;
		value = Number.isNaN(v) ? value : v + (e.num.unit ? ' ' + e.num.unit : '');
		judgeNumber(v, e.num, fails, warns, e.num.unit);
	}
	if (e.json) {
		const j = json;
		if (!j) { fails.push('reply is not JSON'); }
		else {
			for (const c of e.json) {
				const v = getPath(j, c.path);
				if (c.absent) { if (v !== undefined) { fails.push(c.path + ' present'); } continue; }
				if (v === undefined) { fails.push(c.path + ' missing'); continue; }
				if (c.eq !== undefined && v !== c.eq) { (c.warn ? warns : fails).push(c.path + '=' + JSON.stringify(v) + ' (want ' + JSON.stringify(c.eq) + ')'); }
				if (c.min !== undefined || c.max !== undefined || c.warnMin !== undefined || c.warnMax !== undefined) {
					judgeNumber(Number(v), c, fails, warns, c.unit);
				}
				if (c.show) { value = (c.unit && typeof v === 'number') ? v + ' ' + c.unit : v; }
			}
		}
	}
	let status = fails.length ? 'fail' : (warns.length ? 'warn' : 'pass');
	let detail = fails.concat(warns).join('; ') || (value !== undefined ? String(value) : (status === 'pass' && test.okText ? test.okText : firstLine(stdout)));

	if (typeof test.evaluate === 'function') {
		try {
			const r = test.evaluate({out, stdout, json, status, value, getPath});
			if (r) {
				status = r.status || status;
				if (r.value !== undefined) { value = r.value; }
				if (r.detail !== undefined) { detail = r.detail; }
			}
		} catch (x) { status = 'error'; detail = 'evaluate threw: ' + x.message; }
	}
	return {status, value: value === undefined ? null : value, detail};
}

function createRunner({catalog = loadCatalog(), log = () => {}} = {}) {
	const probeCache = new Map();

	async function probe(name) {
		if (!probeCache.has(name)) {
			const p = catalog.probes[name];
			if (!p) { throw new Error('unknown probe ' + name); }
			probeCache.set(name, sh(p.cmd, {timeoutMs: p.timeoutMs || 30000}));
		}
		return probeCache.get(name);
	}

	async function runTest(test) {
		const base = {id: test.id, group: test.group, at: new Date().toISOString()};
		if (test.kind === 'manual') {
			return Object.assign(base, {status: 'manual', value: null, detail: 'needs a person: ' + (test.how || ''), ms: 0});
		}
		const t0 = Date.now();
		try {
			if (test.skipIf) {
				const s = await sh(test.skipIf.cmd, {timeoutMs: 10000});
				if (s.code === 0) { return Object.assign(base, {status: 'skip', value: null, detail: test.skipIf.reason || 'precondition', ms: Date.now() - t0}); }
			}
			let out;
			const run = test.run;
			if (run.type === 'luna') { out = await luna(run.uri, run.payload, run.timeoutMs || 15000); }
			else if (run.type === 'probe') { out = await probe(run.probe); }
			else { out = await sh(run.cmd, {timeoutMs: run.timeoutMs || 20000}); }
			const j = judge(test, out);
			return Object.assign(base, j, {ms: Date.now() - t0, known: j.status === 'fail' || j.status === 'warn' ? (test.known || null) : null});
		} catch (x) {
			return Object.assign(base, {status: 'error', value: null, detail: x.message, ms: Date.now() - t0});
		}
	}

	function select(sel, {includeRisky = false} = {}) {
		let tests = catalog.tests;
		if (sel && sel !== 'all') {
			const ids = String(sel).split(',');
			tests = tests.filter(t => ids.includes(t.id) || ids.includes(t.group));
		}
		if (!includeRisky) { tests = tests.filter(t => !t.risk || t.risk === 'none' || (sel && sel !== 'all' && String(sel).split(',').includes(t.id))); }
		return tests;
	}

	async function run(sel, opts = {}, onResult = () => {}) {
		probeCache.clear();
		const results = [];
		for (const t of select(sel, opts)) {
			const r = await runTest(t);
			results.push(r);
			saveResult(r);
			onResult(r);
			log(r.status + ' ' + r.id);
		}
		return results;
	}

	return {catalog, runTest, run, select};
}

function readResults() {
	try { return JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8')); } catch (e) { return {}; }
}

function saveResult(r) {
	try {
		fs.mkdirSync(STATE_DIR, {recursive: true});
		const all = readResults();
		all[r.id] = {status: r.status, value: r.value, detail: r.detail, at: r.at, note: r.note || null};
		const tmp = RESULTS_FILE + '.tmp';
		fs.writeFileSync(tmp, JSON.stringify(all, null, 1));
		fs.renameSync(tmp, RESULTS_FILE);
	} catch (e) { /* results are a convenience; never fail a test over them */ }
}

function summarize(results) {
	const s = {pass: 0, warn: 0, fail: 0, skip: 0, manual: 0, error: 0, known: 0};
	for (const r of results) {
		s[r.status] = (s[r.status] || 0) + 1;
		if (r.known) { s.known++; }
	}
	return s;
}

/* ---- actions: what the interactive pages ask the device to do ---- */

function wavTone(freq, ms, rate = 48000, amp = 12000) {
	const n = Math.floor(rate * ms / 1000);
	const buf = Buffer.alloc(44 + n * 4);
	buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
	buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(rate, 24);
	buf.writeUInt32LE(rate * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
	buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
	for (let i = 0; i < n; i++) {
		// 5 ms fade in/out so the speaker does not click
		const fade = Math.min(1, i / (rate * 0.005), (n - i) / (rate * 0.005));
		const v = Math.round(amp * fade * Math.sin(2 * Math.PI * freq * i / rate));
		buf.writeInt16LE(v, 44 + i * 4); buf.writeInt16LE(v, 46 + i * 4);
	}
	return buf;
}

function wavStats(file) {
	const b = fs.readFileSync(file);
	if (b.length < 48 || b.toString('ascii', 0, 4) !== 'RIFF') { throw new Error('not a WAV'); }
	const rate = b.readUInt32LE(24);
	let off = 12, dataOff = -1, dataLen = 0;
	while (off + 8 <= b.length) {
		const id = b.toString('ascii', off, off + 4), len = b.readUInt32LE(off + 4);
		if (id === 'data') { dataOff = off + 8; dataLen = Math.min(len, b.length - dataOff); break; }
		off += 8 + len;
	}
	if (dataOff < 0) { throw new Error('no data chunk'); }
	let peak = 0, sum = 0;
	const n = Math.floor(dataLen / 2);
	for (let i = 0; i < n; i++) {
		const v = b.readInt16LE(dataOff + i * 2);
		peak = Math.max(peak, Math.abs(v)); sum += v * v;
	}
	return {frames: n, rate, peak, rms: n ? Math.round(Math.sqrt(sum / n) * 10) / 10 : 0};
}

const ACTIONS = {
	async vibrate({ms = 300} = {}) {
		ms = Math.max(20, Math.min(2000, Number(ms) || 300));
		const l = await luna('luna://com.palm.vibrate/vibrate', {period: 0, duration: ms});
		if (l.json && l.json.returnValue) { return {ok: true, path: 'luna', ms}; }
		// nyx's haptics module finds no device on bluejay: drive the force-feedback input directly
		const py = await sh('python3 ' + quote(path.join(ROOT, 'tools', 'ff_vibrate.py')) + ' --ms ' + ms, {timeoutMs: ms + 5000});
		return {ok: py.code === 0, path: 'evdev', ms, detail: firstLine(py.stdout || py.stderr),
			note: 'com.palm.vibrate failed (' + ((l.json && l.json.errorText) || 'no reply') + ')'};
	},

	async tone({freq = 1000, ms = 500, volume = 30, sink = 'pcm_output'} = {}) {
		freq = Math.max(50, Math.min(16000, Number(freq) || 1000));
		ms = Math.max(50, Math.min(3000, Number(ms) || 500));
		volume = Math.max(1, Math.min(100, Number(volume) || 30));
		const f = '/tmp/hwtest-tone-' + process.pid + '.wav';
		fs.writeFileSync(f, wavTone(freq, ms));
		const r = await sh('paplay --device=' + quote(sink) + ' --volume=' + Math.round(65536 * volume / 100) + ' ' + quote(f), {timeoutMs: ms + 8000});
		try { fs.unlinkSync(f); } catch (e) { /* tmp */ }
		return {ok: r.code === 0, freq, ms, volume, sink, detail: firstLine(r.stderr)};
	},

	async mic({ms = 2000, source = 'source.primary_input'} = {}) {
		ms = Math.max(500, Math.min(10000, Number(ms) || 2000));
		const f = '/tmp/hwtest-mic-' + process.pid + '.wav';
		// no timeout(1) on this rootfs: stop parecord ourselves
		const r = await sh('parecord --device=' + quote(source) + ' --channels=1 --rate=16000 --format=s16le --file-format=wav ' + quote(f) +
			' & p=$!; sleep ' + (ms / 1000) + '; kill $p 2>/dev/null; wait $p 2>/dev/null; true', {timeoutMs: ms + 8000});
		try {
			const st = wavStats(f);
			return Object.assign({ok: st.frames > 0, source}, st, {detail: firstLine(r.stderr)});
		} catch (e) {
			return {ok: false, source, detail: e.message + ' ' + firstLine(r.stderr)};
		} finally { try { fs.unlinkSync(f); } catch (e) { /* tmp */ } }
	},

	/* Record, then play it back: hear yourself. The recording never leaves /tmp and is deleted. */
	async loopback({ms = 3000, volume = 40, source = 'source.primary_input', sink = 'pcm_output'} = {}) {
		ms = Math.max(500, Math.min(8000, Number(ms) || 3000));
		volume = Math.max(1, Math.min(100, Number(volume) || 40));
		const f = '/tmp/hwtest-loop-' + process.pid + '.wav';
		try {
			await sh('parecord --device=' + quote(source) + ' --channels=1 --rate=16000 --format=s16le --file-format=wav ' + quote(f) +
				' & p=$!; sleep ' + (ms / 1000) + '; kill $p 2>/dev/null; wait $p 2>/dev/null; true', {timeoutMs: ms + 8000});
			const st = wavStats(f);
			const r = await sh('paplay --device=' + quote(sink) + ' --volume=' + Math.round(65536 * volume / 100) + ' ' + quote(f), {timeoutMs: ms + 10000});
			return Object.assign({ok: st.frames > 0 && r.code === 0}, st, {detail: firstLine(r.stderr)});
		} catch (e) {
			return {ok: false, detail: e.message};
		} finally { try { fs.unlinkSync(f); } catch (e) { /* tmp */ } }
	},

	/* Every test's last result as one JSON file, for sharing: /var/lib/hwtest/report-<time>.json */
	async report() {
		const cat = loadCatalog(), res = readResults();
		const info = await sh('. /etc/os-release; echo "$PRETTY_NAME"; uname -r; date -u +%Y-%m-%dT%H:%M:%SZ', {timeoutMs: 5000});
		const [os, kernel, when] = info.stdout.trim().split('\n');
		const tests = cat.tests.map(t => Object.assign({id: t.id, group: t.group, title: t.title, kind: t.kind}, res[t.id] || {status: 'untested'}));
		const summary = summarize(tests.filter(t => t.status !== 'untested'));
		fs.mkdirSync(STATE_DIR, {recursive: true});
		const file = path.join(STATE_DIR, 'report-' + String(when).replace(/[:]/g, '') + '.json');
		fs.writeFileSync(file, JSON.stringify({generated: when, os, kernel, summary, tests}, null, 1));
		return {ok: true, path: file, summary};
	},

	async torch({on = true} = {}) {
		const r = await luna('luna://org.webosports.service.torch/set', {on: !!on});
		return {ok: !!(r.json && r.json.returnValue), detail: r.json ? JSON.stringify(r.json) : firstLine(r.stderr)};
	},

	async display({state = 'on'} = {}) {
		const r = await luna('luna://com.palm.display/control/setState', {state});
		return {ok: !!(r.json && r.json.returnValue)};
	},

	/* Raw backlight, 0..max. Transient: the display manager sets its own value on the next state change. */
	async backlight({value} = {}) {
		const dir = '/sys/class/backlight/panel0-backlight/';
		const max = parseInt(fs.readFileSync(dir + 'max_brightness', 'utf8'), 10);
		if (value === undefined) { return {ok: true, max, value: parseInt(fs.readFileSync(dir + 'brightness', 'utf8'), 10)}; }
		const v = Math.max(1, Math.min(max, Math.round(Number(value))));
		fs.writeFileSync(dir + 'brightness', String(v));
		return {ok: true, max, value: v};
	},

	async screenshot({path: out = '/userdata/hwtest-shot.bmp'} = {}) {
		const r = await luna('luna://com.webos.surfacemanager/captureCompositorOutput', {output: out, format: 'BMP'});
		return {ok: !!(r.json && r.json.returnValue), path: out, detail: r.json ? JSON.stringify(r.json) : firstLine(r.stderr)};
	},

	async inputDevices() {
		const txt = fs.readFileSync('/proc/bus/input/devices', 'utf8');
		const devices = [];
		for (const block of txt.split(/\n\n+/)) {
			const name = /N: Name="([^"]*)"/.exec(block), h = /H: Handlers=(.*)/.exec(block);
			if (!name || !h) { continue; }
			const ev = /\bevent(\d+)\b/.exec(h[1]);
			if (ev) { devices.push({name: name[1], event: '/dev/input/event' + ev[1]}); }
		}
		return {ok: true, devices};
	}
};

async function action(name, params) {
	if (!Object.prototype.hasOwnProperty.call(ACTIONS, name)) { return {ok: false, detail: 'unknown action ' + name}; }
	try { return await ACTIONS[name](params || {}); } catch (e) { return {ok: false, detail: e.message}; }
}

module.exports = {ROOT, STATE_DIR, loadCatalog, createRunner, readResults, saveResult, summarize, action, ACTIONS, sh, luna, judge, firstLine, quote};
