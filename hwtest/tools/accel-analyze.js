#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

/*
	Reads the "TRACE [[ms,x,y,z],...]" line probes/accel-trace.qml prints, on stdin, and says how
	hard the phone shook: the standard deviation of the z axis (gravity falls out of it) in
	100 ms windows. A buzz on the desk is ~4, a phone lying still is ~0.02-0.06.

	{"samples":1784,"windows":60,"baseline":0.03,"peak":4.0,"burstsAbove":3,"bursts":[[1500,2100],...]}
*/

let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
	const line = input.split('\n').find(l => l.startsWith('TRACE '));
	if (!line) { console.log(JSON.stringify({error: 'no TRACE line'})); process.exit(1); }
	const data = JSON.parse(line.slice(6));
	const windows = new Map();
	for (const [t, , , z] of data) {
		const k = Math.floor(t / 100);
		if (!windows.has(k)) { windows.set(k, []); }
		windows.get(k).push(z);
	}
	const stds = [];
	for (const [k, zs] of [...windows].sort((a, b) => a[0] - b[0])) {
		if (zs.length < 3) { continue; }
		const mean = zs.reduce((a, b) => a + b, 0) / zs.length;
		stds.push({t: k * 100, std: Math.sqrt(zs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / zs.length)});
	}
	const sorted = stds.map(s => s.std).sort((a, b) => a - b);
	const baseline = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
	const peak = sorted.length ? sorted[sorted.length - 1] : 0;
	// a burst is a run of windows well above both the floor and 0.5
	const thr = Math.max(0.5, baseline * 8);
	const bursts = [];
	for (const s of stds) {
		if (s.std >= thr) {
			if (bursts.length && s.t - bursts[bursts.length - 1][1] <= 100) { bursts[bursts.length - 1][1] = s.t + 100; }
			else { bursts.push([s.t, s.t + 100]); }
		}
	}
	console.log(JSON.stringify({samples: data.length, windows: stds.length, baseline: +baseline.toFixed(3), peak: +peak.toFixed(3), burstsAbove: bursts.length, bursts}));
});
