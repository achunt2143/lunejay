// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

/*
	The hardware test catalog. Plain data, read by engine/hwtest.js and (through
	the service) by the QML app; `luneos-hwtest doc` prints it as Markdown.

	Conventions (see engine/hwtest.js for how a test is judged):
	  kind    auto    runs by itself, `luneos-hwtest run`
	          manual  needs a person (screen, finger, ear); the app drives it
	          info    prints facts, passes if the command succeeds
	  risk    none | display (blanks the screen) | noise | buzz | suspend
	          Anything but none is skipped by `run all` unless --risky is given.
	  known   a note shown when the test fails: this is a known defect of the
	          port, with the reason, not a regression.
	  how     the command a human runs to check the same thing.

	The shell is busybox on a minimal rootfs: no `head -N` (use sed -n 1p), no
	timeout(1), no paste(1). Container commands go through lxc-attach.
*/

const AND = 'lxc-attach -n android -- ';

/* "SENSOR name backend=true active=true reading=[a,b,c]" lines of probes/sensors.qml */
function stillVerdict(stdout, which) {
	let r;
	try { r = JSON.parse(stdout.trim().split('\n').pop()); } catch (e) { return {status: 'error', detail: 'no result from camera_still.py: ' + stdout.slice(-100)}; }
	if (!r.ok) { return {status: 'fail', detail: (which + ' camera: ' + (r.error || 'no image'))}; }
	const mp = Math.round(r.width * r.height / 1e5) / 10;
	const kb = Math.round(r.bytes / 1024);
	if (r.width * r.height < 2e6) { return {status: 'fail', value: mp + ' MP', detail: which + ' camera: only ' + r.width + 'x' + r.height}; }
	// a real photo is 1-2 MB; a lens cap or a dead sensor compresses to almost nothing
	if (r.bytes < 300 * 1024) { return {status: 'warn', value: mp + ' MP, ' + kb + ' KB', detail: which + ' camera: ' + r.width + 'x' + r.height + ' but only ' + kb + ' KB: lens covered or dark?'}; }
	return {status: 'pass', value: mp + ' MP, ' + kb + ' KB', detail: which + ' camera: ' + r.width + 'x' + r.height + ' JPEG, ' + kb + ' KB'};
}

function videoVerdict(stdout, which) {
	let r;
	try { r = JSON.parse(stdout.trim().split('\n').pop()); } catch (e) { return {status: 'error', detail: 'no result from camera_video.py: ' + stdout.slice(-100)}; }
	if (!r.ok) { return {status: 'fail', detail: which + ' camera: ' + (r.error || 'the recording did not finish')}; }
	const mb = Math.round(r.bytes / 1e5) / 10;
	if (r.duration !== undefined && r.duration < 2) { return {status: 'fail', value: r.duration + ' s', detail: which + ' camera: only ' + r.duration + ' s recorded'}; }
	return {status: 'pass', value: (r.width || '?') + 'x' + (r.height || '?') + ', ' + (r.duration || r.seconds) + ' s',
		detail: which + ' camera: ' + (r.width || '?') + 'x' + (r.height || '?') + ' H.264, ' + (r.duration || r.seconds) + ' s, ' + mb + ' MB'};
}

function sensorLine(stdout, name) {
	const m = new RegExp('SENSOR ' + name + ' backend=(\\w+) active=(\\w+) reading=(\\[.*\\]|none)').exec(stdout);
	if (!m) { return null; }
	let vals = null;
	try { vals = m[3] === 'none' ? null : JSON.parse(m[3]); } catch (e) { vals = null; }
	return {backend: m[1] === 'true', active: m[2] === 'true', vals};
}

const mag3 = v => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);

module.exports = {
	groups: [
		{id: 'system', title: 'System'},
		{id: 'display', title: 'Display'},
		{id: 'touch', title: 'Touch'},
		{id: 'buttons', title: 'Buttons'},
		{id: 'haptics', title: 'Haptics'},
		{id: 'audio', title: 'Audio'},
		{id: 'sensors', title: 'Sensors'},
		{id: 'camera', title: 'Camera and torch'},
		{id: 'wifi', title: 'Wi-Fi'},
		{id: 'bluetooth', title: 'Bluetooth'},
		{id: 'nfc', title: 'NFC'},
		{id: 'cellular', title: 'Cellular'},
		{id: 'location', title: 'Location (GNSS)'},
		{id: 'usb', title: 'USB'},
		{id: 'power', title: 'Battery, thermal, power'},
		{id: 'security', title: 'Security (Trusty)'},
		{id: 'biometrics', title: 'Fingerprint'},
		{id: 'software', title: 'webOS software'}
	],

	/* Run once per `run`, shared by the tests that name them. */
	probes: {
		sensors: {cmd: 'QT_QPA_PLATFORM=offscreen qml --apptype core "$HWTEST_PROBES/sensors.qml" 2>&1', timeoutMs: 30000},
		android_services: {cmd: AND + '/system/bin/service list 2>&1', timeoutMs: 15000},
		android_props: {cmd: AND + '/system/bin/getprop 2>&1', timeoutMs: 15000},
		android_log: {cmd: AND + '/system/bin/logcat -d -b all -v time 2>&1', timeoutMs: 30000},
		battery: {cmd: 'luna-send -n 1 -f luna://com.webos.service.battery/com/palm/power/batteryStatusQuery "{}"', timeoutMs: 10000}
	},

	tests: [
		/* ---------------------------------------------------------------- system */
		{id: 'sys.info', group: 'system', title: 'Build and kernel', kind: 'info',
			run: {type: 'shell', cmd: '. /etc/os-release; echo "$PRETTY_NAME, kernel $(uname -r), vendor $(' + AND + '/system/bin/getprop ro.vendor.build.fingerprint | cut -d: -f2- | cut -c1-40)"'},
			how: 'cat /etc/os-release; uname -r; getprop ro.vendor.build.fingerprint (in the container)'},
		{id: 'sys.boot', group: 'system', title: 'systemd state', kind: 'auto',
			run: {type: 'shell', cmd: 'systemctl is-system-running'},
			expect: {regex: '^(running)$', warnRegex: '^(starting|degraded)$', ignoreExit: true},
			how: 'systemctl is-system-running', expectText: 'running',
			known: '"starting" means a unit is stuck in start-pre/post; "degraded" that one failed'},
		{id: 'sys.failed_units', group: 'system', title: 'No failed units', kind: 'auto',
			run: {type: 'shell', cmd: 'systemctl --failed --no-legend --plain'}, expect: {empty: true},
			how: 'systemctl --failed', expectText: 'empty'},
		{id: 'sys.restart_loops', group: 'system', title: 'No service restart loops', kind: 'auto',
			run: {type: 'shell', cmd: "systemctl show --type=service -p Id -p NRestarts | awk -F= '/^Id=/{id=$2} /^NRestarts=/{if ($2+0>3) print id\"=\"$2}'"},
			expect: {empty: true},
			how: 'systemctl show --type=service -p Id -p NRestarts | grep -B1 -v "NRestarts=0"', expectText: 'no unit restarted more than 3 times',
			known: 'webos-connman-adapter looped every 5 s (modprobe cdc_ether not found: modules live in /vendor_dlkm); fixed with "|| true" in webos-connman-adapter.sh'},
		{id: 'sys.kernel', group: 'system', title: 'Kernel', kind: 'auto',
			run: {type: 'shell', cmd: 'uname -r'}, expect: {regex: '^(6\\.1\\.[0-9]+)'},
			how: 'uname -r', expectText: '6.1.x (GKI android14-6.1)'},
		{id: 'sys.memory', group: 'system', title: 'Free memory', kind: 'auto',
			run: {type: 'shell', cmd: "awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo"},
			expect: {num: {re: '^(\\d+)', min: 200, warnMin: 500, unit: 'MiB'}},
			how: 'grep MemAvailable /proc/meminfo', expectText: '>= 500 MiB available'},
		{id: 'sys.swap', group: 'system', title: 'zram swap', kind: 'auto',
			run: {type: 'shell', cmd: "awk 'NR>1{s+=$3} END{print int(s/1024)}' /proc/swaps"},
			expect: {num: {re: '^(\\d+)', min: 1, warnMin: 512, unit: 'MiB'}},
			how: 'cat /proc/swaps', expectText: '~1.3 GiB zram'},
		{id: 'sys.rootfs_free', group: 'system', title: 'Rootfs free space', kind: 'auto',
			run: {type: 'shell', cmd: "df -m / | awk 'NR==2{print $4}'"},
			expect: {num: {re: '^(\\d+)', min: 100, warnMin: 400, unit: 'MiB'}},
			how: 'df -h /', expectText: '>= 400 MiB free',
			known: 'rootfs.img is a 3.2 GB loop file and ~80% full; grow it (resize2fs) before installing more'},
		{id: 'sys.userdata_free', group: 'system', title: 'Userdata free space', kind: 'auto',
			run: {type: 'shell', cmd: "df -m /userdata | awk 'NR==2{print $4}'"},
			expect: {num: {re: '^(\\d+)', min: 1000, warnMin: 5000, unit: 'MiB'}},
			how: 'df -h /userdata', expectText: '>= 5 GiB free'},
		{id: 'sys.clock', group: 'system', title: 'Clock is sane', kind: 'auto',
			run: {type: 'shell', cmd: 'date +%Y'}, expect: {num: {re: '^(\\d+)', min: 2026}},
			how: 'date; hwclock -r', expectText: 'year >= 2026'},
		{id: 'sys.boot_time', group: 'system', title: 'Boot time to multi-user', kind: 'auto',
			run: {type: 'shell', cmd: "systemctl show -p FinishTimestampMonotonic --value | awk '{printf \"%d\\n\", $1/1000000}'"},
			expect: {num: {re: '^(\\d+)', min: 1, max: 240, warnMax: 75, unit: 's'}},
			how: 'systemd-analyze; systemd-analyze critical-chain', expectText: '<= 75 s',
			known: 'was 77-130 s: ofono-binder-wait waited 30 s for a radio slot (container without the host network namespace), and surface-manager sometimes loses 90 s on its first start'},

		/* --------------------------------------------------------------- display */
		{id: 'display.panel', group: 'display', title: 'Panel connected', kind: 'auto',
			run: {type: 'shell', cmd: 'cat /sys/class/drm/card0-DSI-1/status'}, expect: {regex: '^connected$'},
			how: 'cat /sys/class/drm/card0-DSI-1/status', expectText: 'connected'},
		{id: 'display.mode', group: 'display', title: 'Panel mode 1080x2400', kind: 'auto',
			run: {type: 'shell', cmd: 'cat /sys/class/drm/card0-DSI-1/modes'}, expect: {regex: '(1080x2400)'},
			how: 'cat /sys/class/drm/card0-DSI-1/modes', expectText: '1080x2400'},
		{id: 'display.backlight', group: 'display', title: 'Backlight device', kind: 'auto',
			run: {type: 'shell', cmd: 'cat /sys/class/backlight/panel0-backlight/max_brightness'}, expect: {num: {re: '^(\\d+)', min: 255}},
			how: 'cat /sys/class/backlight/panel0-backlight/{brightness,max_brightness,bl_power}', expectText: 'max_brightness 4095'},
		{id: 'display.luna', group: 'display', title: 'Display service', kind: 'auto',
			run: {type: 'luna', uri: 'luna://com.palm.display/control/getProperty', payload: {properties: ['timeout', 'maximumBrightness']}},
			expect: {json: [{path: 'returnValue', eq: true}, {path: 'timeout', show: true, unit: 's'}]},
			how: "luna-send -n 1 -f luna://com.palm.display/control/getProperty '{\"properties\":[\"timeout\"]}'", expectText: 'returnValue true'},
		{id: 'display.power_cycle', group: 'display', title: 'Display off and on', kind: 'auto', risk: 'display',
			run: {type: 'shell', timeoutMs: 40000, cmd:
				'B=/sys/class/backlight/panel0-backlight/bl_power; ' +
				"luna-send -n 1 luna://com.palm.display/control/setState '{\"state\":\"off\"}' >/dev/null; sleep 3; off=$(cat $B); " +
				"luna-send -n 1 luna://com.palm.display/control/setState '{\"state\":\"on\"}' >/dev/null; sleep 3; on=$(cat $B); echo \"off=$off on=$on\""},
			expect: {regex: '^off=4 on=0$'},
			how: "luna-send -n 1 luna://com.palm.display/control/setState '{\"state\":\"off\"}' ; cat bl_power (4 = off, 0 = on)", expectText: 'off=4 on=0 (screen blinks)'},
		{id: 'display.screenshot', group: 'display', title: 'Compositor renders a frame', kind: 'auto',
			run: {type: 'shell', timeoutMs: 20000, cmd:
				'f=/userdata/hwtest-shot.bmp; luna-send -n 1 -f luna://com.webos.surfacemanager/captureCompositorOutput "{\\"output\\":\\"$f\\",\\"format\\":\\"BMP\\"}" >/dev/null; sleep 1; ' +
				's=$(stat -c %s $f 2>/dev/null || echo 0); rm -f $f; echo $s'},
			expect: {num: {re: '^(\\d+)', min: 1000000, unit: 'bytes'}},
			how: "luna-send -n 1 -f luna://com.webos.surfacemanager/captureCompositorOutput '{\"output\":\"/userdata/shot.bmp\",\"format\":\"BMP\"}' (a BMP despite the name; never write it to /tmp)", expectText: '~7.7 MB file'},
		{id: 'display.lcd', group: 'display', title: 'Screen colours', kind: 'manual',
			how: 'App: full-screen red, green, blue, white, black and a gradient; look for dead or stuck pixels and burn-in.'},
		{id: 'display.brightness', group: 'display', title: 'Brightness range', kind: 'manual',
			how: 'App: slider drives the raw backlight 1..4095; the screen must dim and brighten smoothly.'},

		/* ----------------------------------------------------------------- touch */
		{id: 'touch.device', group: 'touch', title: 'Touch controller', kind: 'auto',
			run: {type: 'shell', cmd: "grep -c 'Name=\"fts\"' /proc/bus/input/devices"}, expect: {num: {re: '^(\\d+)', min: 1}},
			how: "grep -A6 'Name=\"fts\"' /proc/bus/input/devices; evtest /dev/input/event3", expectText: 'STM FTS on spi11.0'},
		{id: 'touch.draw', group: 'touch', title: 'Draw anywhere', kind: 'manual',
			how: 'App: drag a finger over the whole screen; the trace must be continuous, with no dead zone.'},
		{id: 'touch.multi', group: 'touch', title: 'Multi-touch (5 fingers)', kind: 'manual',
			how: 'App: put 5 fingers down; the counter must reach 5 and each point must follow its finger.'},
		{id: 'touch.edges', group: 'touch', title: 'Edges and corners', kind: 'manual',
			how: 'App: touch every cell of the grid, corners and edges included, until all turn green.'},

		/* --------------------------------------------------------------- buttons */
		{id: 'buttons.device', group: 'buttons', title: 'Key controller', kind: 'auto',
			run: {type: 'shell', cmd: "grep -c 'Name=\"gpio_keys\"' /proc/bus/input/devices"}, expect: {num: {re: '^(\\d+)', min: 1}},
			how: "grep -A6 'Name=\"gpio_keys\"' /proc/bus/input/devices; evtest /dev/input/event0", expectText: 'gpio_keys (power, volume)'},
		{id: 'buttons.keys', group: 'buttons', title: 'Power and volume keys', kind: 'manual',
			how: 'App: press each hardware key; the service reads /dev/input/event0 and the key lights up.'},

		/* --------------------------------------------------------------- haptics */
		{id: 'haptics.device', group: 'haptics', title: 'Haptic driver (cs40l26)', kind: 'auto',
			run: {type: 'shell', cmd: "grep -c 'Name=\"cs40l26_input\"' /proc/bus/input/devices"}, expect: {num: {re: '^(\\d+)', min: 1}},
			how: "grep -A6 cs40l26_input /proc/bus/input/devices  (B: FF= shows FF_PERIODIC, FF_SINE, FF_CUSTOM, FF_GAIN)", expectText: 'cs40l26_input on event2'},
		{id: 'haptics.hal', group: 'haptics', title: 'Android vibrator HAL', kind: 'auto',
			run: {type: 'probe', probe: 'android_services'}, expect: {regex: '(android.hardware.vibrator.IVibrator/default)'},
			how: 'lxc-attach -n android -- /system/bin/service list | grep -i vibrator', expectText: 'IVibrator/default registered'},
		{id: 'haptics.luna', group: 'haptics', title: 'webOS vibrate service', kind: 'auto', risk: 'buzz',
			run: {type: 'luna', uri: 'luna://com.palm.vibrate/vibrate', payload: {period: 0, duration: 150}},
			expect: {json: [{path: 'returnValue', eq: true}]},
			how: "luna-send -n 1 -f luna://com.palm.vibrate/vibrate '{\"period\":0,\"duration\":300}'", expectText: 'returnValue true, and a buzz',
			okText: 'the vibrate service accepted the call',
			known: 'nyx haptics module found no device: it looked for a vibrator-class device or one fixed by-path node, bluejay has an input force-feedback device (cs40l26_input) with FF_PERIODIC only. Fixed by the nyx haptics patch (fixes/05).'},
		{id: 'haptics.accel', group: 'haptics', title: 'The phone really shakes (accelerometer)', kind: 'auto', risk: 'buzz',
			run: {type: 'shell', timeoutMs: 40000, cmd:
				't=/tmp/hwtest-accel-$$.txt; (QT_QPA_PLATFORM=offscreen qml --apptype core "$HWTEST_PROBES/accel-trace.qml" 2>&1 | sed -n "s/^qml: TRACE /TRACE /p" > $t) & sleep 1.8; ' +
				"luna-send -n 1 luna://com.palm.vibrate/vibrate '{\"period\":0,\"duration\":300}' >/dev/null; wait; node \"$HWTEST_TOOLS/accel-analyze.js\" < $t; rm -f $t"},
			evaluate: ({stdout}) => {
				let r;
				try { r = JSON.parse(stdout.trim().split('\n').pop()); } catch (e) { return {status: 'error', detail: 'no analysis: ' + stdout.slice(0, 80)}; }
				if (r.error) { return {status: 'fail', detail: r.error}; }
				const ok = r.peak >= 0.5 && r.peak >= 8 * r.baseline && r.burstsAbove >= 1;
				return {status: ok ? 'pass' : 'fail', value: 'peak ' + r.peak + ' vs rest ' + r.baseline,
					detail: ok ? r.burstsAbove + ' burst(s), shaking ' + r.peak + ' against ' + r.baseline + ' at rest' : 'no shaking: peak ' + r.peak + ', at rest ' + r.baseline};
			},
			how: 'qml --apptype core probes/accel-trace.qml while com.palm.vibrate/vibrate runs; tools/accel-analyze.js < trace (std of the z axis in 100 ms windows: a buzz on a desk is ~4, still ~0.03)',
			expectText: 'a burst, peak >= 0.5 and >= 8x the resting noise',
			known: 'before the nyx haptics force-feedback patch (fixes/05) com.palm.vibrate fails and nothing shakes'},
		{id: 'haptics.evdev', group: 'haptics', title: 'Vibrate through input force feedback', kind: 'auto', risk: 'buzz',
			run: {type: 'shell', timeoutMs: 15000, cmd: 'python3 "$HWTEST_TOOLS/ff_vibrate.py" --ms 250'}, expect: {regex: '^OK vibrated'},
			how: 'python3 tools/ff_vibrate.py --ms 300  (uploads an FF_PERIODIC FF_SINE effect to /dev/input/event2 and plays it)', expectText: 'OK vibrated, and a buzz',
			skipIf: {cmd: 'command -v python3 >/dev/null 2>&1 && exit 1 || exit 0', reason: 'python3 not installed'}},
		{id: 'haptics.feel', group: 'haptics', title: 'Feel the buzz', kind: 'manual',
			how: 'App: short, medium, long and a double pulse; each must be felt, and not rattle the case.'},

		/* ----------------------------------------------------------------- audio */
		{id: 'audio.server', group: 'audio', title: 'PulseAudio running', kind: 'auto',
			run: {type: 'shell', cmd: 'pactl info'}, expect: {regex: 'Server Name: (pulseaudio)'},
			how: 'pactl info (as root: XDG_RUNTIME_DIR=/run/user/0)', expectText: 'pulseaudio 17'},
		{id: 'audio.sink', group: 'audio', title: 'Speaker sink', kind: 'auto',
			run: {type: 'shell', cmd: 'pactl list short sinks'}, expect: {regex: '(sink.primary_output)'},
			how: 'pactl list short sinks', expectText: 'sink.primary_output (module-droid-card)'},
		{id: 'audio.source', group: 'audio', title: 'Microphone source', kind: 'auto',
			run: {type: 'shell', cmd: 'pactl list short sources'}, expect: {regex: '(source.primary_input)'},
			how: 'pactl list short sources', expectText: 'source.primary_input'},
		{id: 'audio.tone', group: 'audio', title: 'Speaker plays a tone', kind: 'auto', risk: 'noise',
			run: {type: 'shell', timeoutMs: 20000, cmd: 'node "$HWTEST_ROOT/engine/cli.js" action tone \'{"freq":1000,"ms":500,"volume":30}\''},
			expect: {regex: '"ok": true'}, okText: 'played a 1 kHz tone',
			how: 'paplay --device=pcm_output --volume=19660 tone.wav (a 1 kHz tone at 30% stream volume)', expectText: 'a beep'},
		{id: 'audio.mic', group: 'audio', title: 'Microphone hears something', kind: 'auto',
			run: {type: 'shell', timeoutMs: 20000, cmd: 'node "$HWTEST_ROOT/engine/cli.js" action mic \'{"ms":2000}\''},
			expect: {regex: '"ok": true', num: {re: '"rms": ([0-9.]+)', min: 20, warnMin: 60}},
			how: 'parecord --device=source.primary_input --channels=1 --rate=16000 x.wav ; measure RMS (silence in a quiet room is still > 60)', expectText: 'RMS > 60 in a normal room',
			skipIf: {cmd: 'pactl list short sources | grep -q source.primary_input && exit 1 || exit 0', reason: 'no microphone source'}},
		{id: 'audio.hear', group: 'audio', title: 'Speaker and microphone', kind: 'manual',
			how: 'App: tone buttons for the speaker; record 3 s and play it back for the microphone.'},

		/* --------------------------------------------------------------- sensors */
		{id: 'sensors.accel', group: 'sensors', title: 'Accelerometer', kind: 'auto',
			run: {type: 'probe', probe: 'sensors'},
			evaluate: ({stdout}) => {
				const s = sensorLine(stdout, 'accelerometer');
				if (!s || !s.backend || !s.vals) { return {status: 'fail', detail: 'no accelerometer'}; }
				const g = mag3(s.vals);
				return {status: g > 8.5 && g < 11.2 ? 'pass' : 'fail', value: g.toFixed(2) + ' m/s2', detail: '|a| = ' + g.toFixed(2) + ' m/s2 (hold still: ~9.8)'};
			},
			how: 'qml --apptype core probes/sensors.qml (QtSensors over sensorfwd); or Messwerk', expectText: '|a| ~ 9.8 m/s2 at rest'},
		{id: 'sensors.gyro', group: 'sensors', title: 'Gyroscope', kind: 'auto',
			run: {type: 'probe', probe: 'sensors'},
			evaluate: ({stdout}) => {
				const s = sensorLine(stdout, 'gyroscope');
				if (!s || !s.backend || !s.vals) { return {status: 'fail', detail: 'no gyroscope'}; }
				const w = mag3(s.vals);
				return {status: w < 1 ? 'pass' : 'warn', value: w.toFixed(3) + ' rad/s', detail: '|w| = ' + w.toFixed(3) + ' rad/s (~0 at rest)'};
			},
			how: 'qml --apptype core probes/sensors.qml', expectText: '|w| ~ 0 at rest'},
		{id: 'sensors.mag', group: 'sensors', title: 'Magnetometer', kind: 'auto',
			run: {type: 'probe', probe: 'sensors'},
			evaluate: ({stdout}) => {
				const s = sensorLine(stdout, 'magnetometer');
				if (!s || !s.backend || !s.vals) { return {status: 'fail', detail: 'no magnetometer'}; }
				const uT = mag3(s.vals) * 1e6;
				const xyz = s.vals.slice(0, 3).map(v => (v * 1e6).toFixed(0)).join(', ');
				return {status: uT >= 15 && uT <= 120 ? 'pass' : 'warn', value: uT.toFixed(0) + ' uT',
					detail: '|B| = ' + uT.toFixed(0) + ' uT (x, y, z = ' + xyz + '; earth field 25-65 uT; calibration ' + Math.round((s.vals[3] || 0) * 100) + '%)'};
			},
			how: 'qml --apptype core probes/sensors.qml. A person is needed to tell a calibration offset from a magnet: move the phone away from the desk, speakers and cables, then turn it in figure-8s while watching the Hardware Test > Sensors page: a good sensor keeps |B| at 25-65 uT in every orientation',
			expectText: '|B| 15-120 uT away from magnets',
			known: 'reads far above the earth field and the HAL calls it unreliable (accuracy 0): an uncalibrated sensor with a large fixed offset, or a magnet beside the phone. See fixes/11-magnetometer'},
		{id: 'sensors.proximity', group: 'sensors', title: 'Proximity', kind: 'auto',
			run: {type: 'probe', probe: 'sensors'},
			evaluate: ({stdout}) => {
				const s = sensorLine(stdout, 'proximity');
				if (!s || !s.backend || !s.vals) { return {status: 'fail', detail: 'no proximity sensor'}; }
				return {status: 'pass', value: s.vals[0] ? 'near' : 'far', detail: s.vals[0] ? 'near' : 'far'};
			},
			how: 'qml --apptype core probes/sensors.qml; cover the top of the screen for "near"', expectText: 'a reading'},
		{id: 'sensors.light', group: 'sensors', title: 'Ambient light', kind: 'auto',
			run: {type: 'probe', probe: 'sensors'},
			evaluate: ({stdout}) => {
				const s = sensorLine(stdout, 'light');
				if (!s || !s.backend || !s.vals) { return {status: 'fail', detail: 'no light sensor'}; }
				return {status: s.vals[0] > 0 ? 'pass' : 'warn', value: s.vals[0] + ' lx', detail: s.vals[0] + ' lx' + (s.vals[0] > 0 ? '' : ' (dark room or covered?)')};
			},
			how: 'qml --apptype core probes/sensors.qml; cover the sensor and the value drops', expectText: '> 0 lx in daylight'},
		{id: 'sensors.pressure', group: 'sensors', title: 'Barometer', kind: 'auto',
			run: {type: 'probe', probe: 'sensors'},
			evaluate: ({stdout}) => {
				const s = sensorLine(stdout, 'pressure');
				if (!s || !s.backend || !s.vals) { return {status: 'fail', detail: 'no barometer backend'}; }
				const hpa = Math.round(s.vals[0] / 100);
				// 300..1100 hPa covers the summit of Everest to the Dead Sea shore; anything else is a broken reading
				if (hpa < 300 || hpa > 1100) { return {status: 'fail', value: hpa + ' hPa', detail: hpa + ' hPa is not an air pressure'}; }
				return {status: 'pass', value: hpa + ' hPa', detail: hpa + ' hPa'};
			},
			how: 'qml --apptype core probes/sensors.qml  (sensorfwd itself: busctl --system call com.nokia.SensorService /SensorManager local.SensorManager requestSensor sx pressuresensor $$, then start/pressure on /SensorManager/pressuresensor)',
			expectText: '300..1100 hPa (about 1000 at sea level, less with height)',
			known: 'sensorfwd has the sensor (hybris pressure adaptor, ICP10101 in the HAL) but the QtSensors sensorfw plugin had no QPressureSensor backend: needs fixes/09 (sensorfwpressuresensor + QPressureSensor=sensorfw.pressuresensor in /etc/xdg/QtProject/Sensors.conf)'},

		{id: 'sensors.live', group: 'sensors', title: 'Live sensors', kind: 'manual',
			how: 'App: accelerometer, gyroscope, magnetometer, proximity, light and orientation live. Tilt, turn and shake it; cover the top and the light sensor.'},

		/* ---------------------------------------------------------- camera, torch */
		{id: 'camera.provider', group: 'camera', title: 'Camera HAL provider', kind: 'auto',
			run: {type: 'probe', probe: 'android_services'}, expect: {regex: '(android.hardware.camera.provider.ICameraProvider/internal/0)'},
			how: 'lxc-attach -n android -- /system/bin/service list | grep -i camera', expectText: 'ICameraProvider/internal/0 registered'},
		{id: 'camera.service', group: 'camera', title: 'Android camera service', kind: 'auto',
			run: {type: 'probe', probe: 'android_services'}, expect: {regex: '(media\\.camera)\\b'},
			how: 'lxc-attach -n android -- /system/bin/service list | grep media.camera', expectText: 'media.camera registered (the API1 shim droidmedia talks to)'},
		{id: 'camera.droidcamsrc', group: 'camera', title: 'gst-droid camera plugin loads', kind: 'auto',
			run: {type: 'shell', timeoutMs: 40000, cmd:
				'GST_PLUGIN_PATH=/usr/lib/gstreamer-1.0-gated GST_REGISTRY=/var/cache/xdg/gstreamer-1.0/registry-droid.bin XDG_CACHE_HOME=/var/cache/xdg gst-inspect-1.0 droidcamsrc 2>&1 | grep -m1 "Android HAL camera source"'},
			expect: {regex: '(Android HAL camera source)'},
			how: 'GST_PLUGIN_PATH=/usr/lib/gstreamer-1.0-gated gst-inspect-1.0 droidcamsrc  (the plugin sits outside the default path; gst-droid-gate.service adds it to the systemd environment, not to a shell)',
			expectText: 'droidcamsrc, "Android HAL camera source"',
			known: 'the plugin is gated until the Android media services answer: systemctl status gst-droid-gate; journalctl -u gst-droid-gate'},
		{id: 'camera.props', group: 'camera', title: 'Product properties the camera HAL needs', kind: 'auto',
			run: {type: 'shell', cmd: 'printf "%s|%s\n" "$(getprop ro.product.product.manufacturer)" "$(getprop ro.product.product.model)"'},
			evaluate: ({stdout}) => {
				const [make, model] = stdout.trim().split('|');
				return make && model ? {status: 'pass', value: make + ' ' + model, detail: 'ro.product.product.manufacturer and .model are set (' + make + ', ' + model + ')'}
					: {status: 'fail', detail: 'ro.product.product.manufacturer or .model is empty'};
			},
			how: 'getprop ro.product.product.manufacturer; getprop ro.product.product.model  (host getprop reads the container\'s property area)',
			expectText: 'both set',
			known: 'the GSI has no /product/etc/build.prop, and Google\'s camera HAL builds the EXIF Make and Model from these: with them empty its snapshot path fails and a still capture never completes (the front camera always, the back one with the flash off). The bluejay adaptation sets them with deviceinfo_android_props (fixes/13)'},
		{id: 'camera.still', group: 'camera', title: 'Back camera takes a photo', kind: 'auto', risk: 'camera',
			run: {type: 'shell', timeoutMs: 60000, cmd: 'python3 "$HWTEST_TOOLS/camera_still.py" --camera 0 --flash off --out /tmp/hwtest-still.jpg; rm -f /tmp/hwtest-still.jpg'},
			evaluate: ({stdout}) => stillVerdict(stdout, 'back'),
			how: 'python3 tools/camera_still.py --camera 0 --flash off  (droidcamsrc as the Camera app uses it: viewfinder running, then start-capture; prints one JSON line; the photo is deleted again)',
			expectText: 'a JPEG of at least 2 MP and 300 KB',
			known: 'no image: check camera.props first (a missing ro.product.product.* hangs the capture), then that no app holds the camera open'},
		{id: 'camera.front', group: 'camera', title: 'Front camera takes a photo', kind: 'auto', risk: 'camera',
			run: {type: 'shell', timeoutMs: 60000, cmd: 'python3 "$HWTEST_TOOLS/camera_still.py" --camera 1 --out /tmp/hwtest-still.jpg; rm -f /tmp/hwtest-still.jpg'},
			evaluate: ({stdout}) => stillVerdict(stdout, 'front'),
			how: 'python3 tools/camera_still.py --camera 1',
			expectText: 'a JPEG of at least 2 MP and 300 KB',
			known: 'the front camera has no flash, so before fixes/13 its capture always hung (see camera.props)'},
		{id: 'camera.video', group: 'camera', title: 'Back camera records video', kind: 'auto', risk: 'camera',
			run: {type: 'shell', timeoutMs: 90000, cmd: 'python3 "$HWTEST_TOOLS/camera_video.py" --camera 0 --seconds 3 --out /tmp/hwtest-video.mp4; rm -f /tmp/hwtest-video.mp4'},
			evaluate: ({stdout}) => videoVerdict(stdout, 'back'),
			how: 'python3 tools/camera_video.py --camera 0 --seconds 3  (droidcamsrc in video mode, vidsrc linked to an encoded H.264 chain so Android\'s hardware recorder is used; start-capture, 3 s, stop-capture; the clip is deleted again)',
			expectText: 'an H.264 MP4 of about 3 s at 1920x1088',
			known: 'a raw chain (droidvenc) is refused in raw preview mode; no frames at all: see camera.props and that no app holds the camera'},
		{id: 'camera.video_front', group: 'camera', title: 'Front camera records video', kind: 'auto', risk: 'camera',
			run: {type: 'shell', timeoutMs: 90000, cmd: 'python3 "$HWTEST_TOOLS/camera_video.py" --camera 1 --seconds 3 --out /tmp/hwtest-video.mp4; rm -f /tmp/hwtest-video.mp4'},
			evaluate: ({stdout}) => videoVerdict(stdout, 'front'),
			how: 'python3 tools/camera_video.py --camera 1 --seconds 3',
			expectText: 'an H.264 MP4 of about 3 s at 1920x1088'},
		{id: 'camera.web', group: 'camera', title: 'Camera in web apps', kind: 'manual',
			open: 'org.webosports.app.testr', openLabel: 'Testr',
			how: 'Testr > Camera (or any web app that uses getUserMedia): the picture must show. These go through com.webos.service.camera2, which has its own droid plugin (/usr/lib/camera/libhal-droid.so): getCameraList lists camera1 "Droidbackcamera" and camera2 "Droidfrontcamera".'},
		{id: 'camera.capture', group: 'camera', title: 'Take a picture', kind: 'manual',
			open: 'org.webosports.app.camera', openLabel: 'Camera',
			how: 'Unlock the phone, open the Camera app: the viewfinder must show a live picture. Take a photo with the back camera, switch to the front camera and take another, try flash on/off, and record a short video.'},
		{id: 'torch.service', group: 'camera', title: 'Torch service sees a LED', kind: 'auto',
			run: {type: 'luna', uri: 'luna://org.webosports.service.torch/getStatus', payload: {}},
			expect: {json: [{path: 'returnValue', eq: true}, {path: 'available', eq: true}]},
			how: "luna-send -n 1 -f luna://org.webosports.service.torch/getStatus '{}'", expectText: 'available true',
			okText: 'torchd drives the flash through halium-torch-bridge',
			known: 'torchd finds no LED: the flash is an LM3644 behind LWIS (no /sys/class/leds node), only the camera HAL can switch it. halium-torch-bridge does that: check `systemctl status halium-torch-bridge` and that /etc/nyx.conf has torch_path=/run/torch-bridge/switch (bluejay adaptation, fixes/06).'},
		{id: 'torch.chip', group: 'camera', title: 'Torch switches the flash chip', kind: 'auto', risk: 'light',
			run: {type: 'shell', timeoutMs: 20000, cmd:
				'S=$(ls -d /sys/kernel/debug/lwis/flash-* 2>/dev/null | sed -n 1p); [ -n "$S" ] || { echo "no LWIS flash device"; exit 1; }; ' +
				"luna-send -n 1 -f luna://org.webosports.service.torch/set '{\"on\":true}' >/dev/null; sleep 2; on=$(sed -n 1p $S/dev_info); " +
				"luna-send -n 1 -f luna://org.webosports.service.torch/set '{\"on\":false}' >/dev/null; sleep 1; off=$(sed -n 1p $S/dev_info); " +
				'echo "on: $on"; echo "off: $off"'},
			evaluate: ({stdout}) => {
				const on = /on: .*State: (\w+)/.exec(stdout), off = /off: .*State: (\w+)/.exec(stdout);
				if (!on || !off) { return {status: 'fail', detail: stdout.trim().split('\n')[0] || 'no flash device state'}; }
				const ok = on[1] === 'Enabled' && off[1] === 'Disabled';
				return {status: ok ? 'pass' : 'fail', value: on[1] + ' then ' + off[1],
					detail: ok ? 'the LM3644 was Enabled while on and Disabled after' : 'flash chip was ' + on[1] + ' while on and ' + off[1] + ' after'};
			},
			how: "torch set on, read State in /sys/kernel/debug/lwis/flash-lm3644/dev_info (LWIS enables the device only while the HAL holds the torch), set off, read again. io_history in the same directory lists the I2C writes",
			expectText: 'Enabled while on, Disabled after',
			known: 'the torch request never reaches the camera HAL: see torch.service'},
		{id: 'torch.light', group: 'camera', title: 'Torch lights up', kind: 'manual',
			how: 'App: toggle the torch; the flash LED on the back must light.'},

		/* ------------------------------------------------------------------ wifi */
		{id: 'wifi.iface', group: 'wifi', title: 'wlan0 and P2P interfaces', kind: 'auto',
			run: {type: 'shell', cmd: 'iw dev'}, expect: {regex: 'Interface (wlan0)'},
			how: 'iw dev', expectText: 'wlan0 (managed), wlan1 (P2P-device)'},
		{id: 'wifi.link', group: 'wifi', title: 'Associated, signal level', kind: 'auto',
			run: {type: 'shell', cmd: 'iw dev wlan0 link'}, expect: {regex: 'Connected to', num: {re: 'signal: (-?\\d+) dBm', min: -85, warnMin: -75, unit: 'dBm'}},
			how: 'iw dev wlan0 link', expectText: 'Connected, signal better than -75 dBm'},
		{id: 'wifi.5ghz', group: 'wifi', title: '5 GHz channels supported', kind: 'auto',
			run: {type: 'shell', cmd: "iw phy | grep -cE '\\* 5[0-9]{3}(\\.0)? MHz'"}, expect: {num: {re: '^(\\d+)', min: 1}},
			how: 'iw phy | grep "5[0-9][0-9][0-9]"', expectText: '> 0 channels'},
		{id: 'wifi.ip', group: 'wifi', title: 'IPv4 address', kind: 'auto',
			skipIf: {cmd: "iw dev wlan0 link | grep -q 'Connected to' && exit 1 || exit 0", reason: 'not associated'},
			run: {type: 'shell', cmd: "ip -4 -o addr show wlan0 | awk '{print $4}'"}, expect: {regex: '^(\\d+\\.\\d+\\.\\d+\\.\\d+/\\d+)'},
			how: 'ip -4 addr show wlan0', expectText: 'a DHCP lease'},
		{id: 'wifi.internet', group: 'wifi', title: 'Internet reachable', kind: 'auto',
			skipIf: {cmd: "iw dev wlan0 link | grep -q 'Connected to' && exit 1 || exit 0", reason: 'not associated'},
			run: {type: 'shell', timeoutMs: 20000, cmd: 'ping -c 3 -W 3 1.1.1.1'}, expect: {num: {re: ' = [0-9.]+/([0-9.]+)/', max: 2000, warnMax: 300, unit: 'ms'}},
			how: 'ping -c 3 1.1.1.1', expectText: '0% loss'},
		{id: 'wifi.dns', group: 'wifi', title: 'DNS resolves', kind: 'auto',
			skipIf: {cmd: "iw dev wlan0 link | grep -q 'Connected to' && exit 1 || exit 0", reason: 'not associated'},
			run: {type: 'shell', timeoutMs: 15000, cmd: 'nslookup example.com'}, expect: {regex: 'Address 1: ([0-9.]+)'},
			how: 'nslookup example.com', expectText: 'an address'},
		{id: 'wifi.scan', group: 'wifi', title: 'Scan sees networks', kind: 'auto',
			run: {type: 'shell', timeoutMs: 25000, cmd: "iw dev wlan0 scan | grep -c '^BSS'"}, expect: {num: {re: '^(\\d+)', min: 1, warnMin: 3}},
			how: 'iw dev wlan0 scan | grep -c ^BSS', expectText: 'several access points'},
		{id: 'wifi.webos', group: 'wifi', title: 'webOS connection manager', kind: 'auto',
			run: {type: 'luna', uri: 'luna://com.webos.service.connectionmanager/getStatus', payload: {}},
			expect: {json: [{path: 'returnValue', eq: true}, {path: 'wifi.state', eq: 'connected', show: true}]},
			how: "luna-send -n 1 -f luna://com.webos.service.connectionmanager/getStatus '{}'", expectText: 'wifi.state connected',
			known: 'errorCode 4 "Connman service unavailable" while webos-connman-adapter restart-loops (see sys.restart_loops)'},
		{id: 'wifi.p2p', group: 'wifi', title: 'Wi-Fi Direct device', kind: 'auto',
			run: {type: 'shell', cmd: 'iw dev'}, expect: {regex: 'type (P2P-device)'},
			how: 'iw dev', expectText: 'a P2P-device interface'},

		/* ------------------------------------------------------------- bluetooth */
		{id: 'bt.controller', group: 'bluetooth', title: 'hci0 up', kind: 'auto',
			run: {type: 'shell', cmd: 'hciconfig hci0'}, expect: {regex: '(UP RUNNING)'},
			how: 'hciconfig -a', expectText: 'UP RUNNING (virtual bus via bluebinder)'},
		{id: 'bt.powered', group: 'bluetooth', title: 'Controller powered', kind: 'auto',
			run: {type: 'shell', cmd: 'bluetoothctl show'}, expect: {regex: 'Powered: (yes)'},
			how: 'bluetoothctl show', expectText: 'Powered: yes'},
		{id: 'bt.services', group: 'bluetooth', title: 'bluebinder and bluetooth services', kind: 'auto',
			run: {type: 'shell', cmd: 'systemctl is-active bluebinder bluetooth bluejay-bluetooth-fixup | tr "\\n" " "'}, expect: {regex: '^active active active'},
			how: 'systemctl is-active bluebinder bluetooth', expectText: 'all active',
			known: 'bluebinder waits for init.svc.*bluetooth; the vendor service is bcmbtlinux (needs the two seds of meta-webos-ports 78cc2839b)'},
		{id: 'bt.scan', group: 'bluetooth', title: 'Scan finds devices', kind: 'auto',
			run: {type: 'shell', timeoutMs: 25000, cmd: "bluetoothctl --timeout 6 scan on | grep -c 'NEW.*Device'"}, expect: {num: {re: '^(\\d+)', min: 0, warnMin: 1}},
			how: 'bluetoothctl --timeout 6 scan on', expectText: 'one or more devices (needs something discoverable nearby)'},

		/* ------------------------------------------------------------------- nfc */
		{id: 'nfc.status', group: 'nfc', title: 'NFC controller up', kind: 'auto',
			run: {type: 'luna', uri: 'luna://com.webos.service.nfc/getStatus', payload: {}},
			expect: {json: [{path: 'returnValue', eq: true}, {path: 'available', eq: true}, {path: 'powered', eq: true}, {path: 'adapterPath', show: true}]},
			how: "luna-send -n 1 -f luna://com.webos.service.nfc/getStatus '{}'", expectText: 'available, powered'},
		{id: 'nfc.hal', group: 'nfc', title: 'Android NFC HAL', kind: 'auto',
			run: {type: 'probe', probe: 'android_services'}, expect: {regex: '(android.hardware.nfc.INfc/default)'},
			how: 'lxc-attach -n android -- /system/bin/service list | grep nfc', expectText: 'INfc/default registered'},
		{id: 'nfc.tag', group: 'nfc', title: 'Read a tag', kind: 'manual',
			how: "Hold an NFC tag to the back of the phone, then: luna-send -n 1 -f luna://com.webos.service.nfc/getTagInfo '{}'"},

		/* -------------------------------------------------------------- cellular */
		{id: 'cell.slots', group: 'cellular', title: 'Radio slots registered', kind: 'auto',
			run: {type: 'shell', cmd: 'journalctl -b -t ofono-binder-wait.sh --no-pager -o cat | tail -n 1'}, expect: {regex: '(all slots registered[^\\n]*)'},
			how: 'journalctl -b -t ofono-binder-wait.sh', expectText: 'all slots registered: slot1 slot2',
			known: 'with the container in its own network namespace rild_exynos cannot find rmnet0 ("RIL RESET by RilApplication Init Fail") and no slot registers; the script gives up after 30 s. Fix: lxc.namespace.keep = ipc user net (mount-android.sh, see mount-android-exynos-keep-net.patch)'},
		{id: 'cell.ofono', group: 'cellular', title: 'ofono sees a modem', kind: 'auto',
			run: {type: 'shell', cmd: 'busctl --system call org.ofono / org.ofono.Manager GetModems'}, expect: {notRegex: '^a\\(oa\\{sv\\}\\) 0$'}, okText: '/ril_0 present',
			how: 'busctl --system call org.ofono / org.ofono.Manager GetModems', expectText: 'at least /ril_0',
			known: 'no radio slot, so ofono-binder-plugin has no modem'},
		{id: 'cell.modem', group: 'cellular', title: 'Modems powered', kind: 'auto',
			run: {type: 'shell', cmd: "for m in /ril_0 /ril_1; do busctl --system --json=short call org.ofono $m org.ofono.Modem GetProperties | jq -r --arg m $m '.data[0] | $m + \" powered=\" + (.Powered.data|tostring) + \" online=\" + (.Online.data|tostring)'; done"},
			expect: {regex: '^(/ril_0 powered=true[^\\n]*\\n/ril_1 powered=true)'},
			how: 'busctl --system call org.ofono /ril_0 org.ofono.Modem GetProperties  (never print the Serial: it is the IMEI); /ril_1 is the second slot (the eSIM on a Pixel 6a)', expectText: 'both modems powered=true online=true'},
		{id: 'cell.sim', group: 'cellular', title: 'SIM present', kind: 'auto',
			run: {type: 'shell', cmd: "for m in /ril_0 /ril_1; do busctl --system --json=short call org.ofono $m org.ofono.SimManager GetProperties | jq -e '.data[0].Present.data == true' >/dev/null 2>&1 && { echo $m; break; }; done; true"},
			evaluate: ({stdout}) => (/^\/ril_\d/.test(stdout.trim()) ? {status: 'pass', value: stdout.trim(), detail: 'a SIM is present in ' + stdout.trim()} : {status: 'warn', detail: 'no SIM detected in either slot (insert one to test registration)'}),
			how: 'busctl --system call org.ofono /ril_0 org.ofono.SimManager GetProperties  (Present only: the rest is the IMSI and ICCID), then /ril_1', expectText: 'a SIM in slot /ril_0 or /ril_1',
			known: 'no SIM in the phone: everything up to the SIM is covered by cell.radio, cell.baseband, cell.telephony and cell.provision'},
		{id: 'cell.radio', group: 'cellular', title: 'Radio daemons running', kind: 'auto',
			run: {type: 'shell', cmd: "lxc-attach -n android -- /system/bin/sh -c 'ps -A -o NAME' 2>/dev/null | grep -E '^(rild_exynos|cbd|shared_modem_platform|vendor.google.radioext@1.0-service)$' | sort | tr '\\n' ' '"},
			evaluate: ({stdout}) => {
				const need = ['cbd', 'rild_exynos', 'shared_modem_platform', 'vendor.google.radioext@1.0-service'];
				const have = stdout.trim().split(/\s+/);
				const missing = need.filter(n => !have.includes(n));
				return missing.length ? {status: 'fail', detail: 'not running in the container: ' + missing.join(', ')} : {status: 'pass', detail: 'rild_exynos, cbd (modem boot), shared_modem_platform and radioext are running'};
			},
			how: 'lxc-attach -n android -- /system/bin/ps -A | grep -E "rild|cbd|modem|radioext"', expectText: 'rild_exynos, cbd, shared_modem_platform, vendor.google.radioext all running',
			known: 'the vendor RIL needs the host network namespace (fixes/02); see cell.slots'},
		{id: 'cell.baseband', group: 'cellular', title: 'Baseband firmware answers', kind: 'auto',
			run: {type: 'shell', cmd: "busctl --system --json=short call org.ofono /ril_0 org.ofono.Modem GetProperties | jq -r '.data[0].Revision.data // empty'"},
			evaluate: ({stdout}) => (stdout.trim() ? {status: 'pass', value: stdout.trim(), detail: 'baseband ' + stdout.trim()} : {status: 'fail', detail: 'ofono has no modem revision: the modem firmware did not answer'}),
			how: 'busctl --system call org.ofono /ril_0 org.ofono.Modem GetProperties  (Revision is the modem firmware version, not an identifier of the phone)', expectText: 'a firmware revision such as g5123b-145971-251030-B-14356419'},
		{id: 'cell.telephony', group: 'cellular', title: 'webOS telephony service answers', kind: 'auto',
			run: {type: 'shell', cmd: "luna-send -n 1 -f luna://com.webos.service.telephony/powerQuery '{}' | jq -r '.extended.powerState // \"none\"'; luna-send -n 1 -f luna://com.webos.service.telephony/simStatusQuery '{}' | jq -r '.extended.state // \"none\"'"},
			evaluate: ({stdout}) => {
				const [power, sim] = stdout.trim().split('\n');
				if (power !== 'on') { return {status: 'fail', detail: 'telephony power state is "' + power + '"'}; }
				return {status: 'pass', value: 'power ' + power + ', SIM ' + sim, detail: 'telephony is on; SIM status "' + sim + '"' + (sim === 'siminvalid' ? ' (no SIM)' : '')};
			},
			how: "luna-send -n 1 -f luna://com.webos.service.telephony/powerQuery '{}' and simStatusQuery (the methods are ...Query, not get...)", expectText: 'power on; SIM status siminvalid without a SIM, otherwise ready or a PIN state'},
		{id: 'cell.provision', group: 'cellular', title: 'APN data in place for mobile data', kind: 'auto',
			run: {type: 'shell', cmd: '[ -s /usr/share/ofono/provision.db ] && [ -s /usr/share/mobile-broadband-provider-info/apns-conf.xml ] && grep -q AutoSelectDataSim /etc/ofono/main.conf && echo ok || echo missing'},
			expect: {regex: '^(ok)'},
			how: "ls -la /usr/share/ofono/provision.db /usr/share/mobile-broadband-provider-info/; grep AutoSelectDataSim /etc/ofono/main.conf  (ofono provisions the default APN from the SIM's MCC/MNC; connman has the ofono plugin built in)", expectText: 'ok',
			known: 'without the provisioning database ofono creates no internet context and mobile data cannot come up by itself'},
		{id: 'cell.network', group: 'cellular', title: 'Registered on a network', kind: 'auto',
			skipIf: {cmd: "[ -n \"$(for m in /ril_0 /ril_1; do busctl --system --json=short call org.ofono $m org.ofono.SimManager GetProperties | jq -e '.data[0].Present.data == true' >/dev/null 2>&1 && { echo $m; break; }; done)\" ] && exit 1 || exit 0", reason: 'no SIM'},
			run: {type: 'shell', cmd: "M=$(for m in /ril_0 /ril_1; do busctl --system --json=short call org.ofono $m org.ofono.SimManager GetProperties | jq -e '.data[0].Present.data == true' >/dev/null 2>&1 && { echo $m; break; }; done); busctl --system --json=short call org.ofono $M org.ofono.NetworkRegistration GetProperties | jq -r '.data[0] | .Status.data + \" \" + (.Technology.data // \"-\") + \" \" + (.Name.data // \"-\")'"},
			expect: {regex: '^(registered|roaming)'},
			how: 'busctl --system call org.ofono /ril_0 org.ofono.NetworkRegistration GetProperties  (the slot that has the SIM)', expectText: 'registered (home) or roaming; the technology (lte, umts, gsm) and the operator name follow',
			known: 'written before a SIM was available: check the first real run'},
		{id: 'cell.signal', group: 'cellular', title: 'Signal bars', kind: 'auto',
			skipIf: {cmd: "[ -n \"$(for m in /ril_0 /ril_1; do busctl --system --json=short call org.ofono $m org.ofono.SimManager GetProperties | jq -e '.data[0].Present.data == true' >/dev/null 2>&1 && { echo $m; break; }; done)\" ] && exit 1 || exit 0", reason: 'no SIM'},
			run: {type: 'shell', cmd: "luna-send -n 1 -f luna://com.webos.service.telephony/signalStrengthQuery '{}' | jq -r '.extended.bars // \"none\"'"},
			evaluate: ({stdout}) => { const n = parseInt(stdout.trim(), 10); return n > 0 ? {status: 'pass', value: n + ' bars', detail: n + ' bars'} : {status: 'warn', detail: 'no bars (poor coverage or not registered)'}; },
			how: "luna-send -n 1 -f luna://com.webos.service.telephony/signalStrengthQuery '{}'", expectText: '1 or more bars with a SIM'},
		{id: 'cell.data', group: 'cellular', title: 'Mobile data attached', kind: 'auto',
			skipIf: {cmd: "[ -n \"$(for m in /ril_0 /ril_1; do busctl --system --json=short call org.ofono $m org.ofono.SimManager GetProperties | jq -e '.data[0].Present.data == true' >/dev/null 2>&1 && { echo $m; break; }; done)\" ] && exit 1 || exit 0", reason: 'no SIM'},
			run: {type: 'shell', cmd: "M=$(for m in /ril_0 /ril_1; do busctl --system --json=short call org.ofono $m org.ofono.SimManager GetProperties | jq -e '.data[0].Present.data == true' >/dev/null 2>&1 && { echo $m; break; }; done); busctl --system --json=short call org.ofono $M org.ofono.ConnectionManager GetProperties | jq -r '.data[0] | \"attached=\" + (.Attached.data|tostring) + \" powered=\" + (.Powered.data|tostring)'; busctl --system --json=short call net.connman / net.connman.Manager GetTechnologies | jq -r '[.data[0][] | select(.[1].Type.data == \"cellular\") | \"cellular connected=\" + (.[1].Connected.data|tostring)] | .[0] // \"no cellular technology in connman\"'"},
			expect: {regex: '^(attached=true)'},
			how: 'busctl --system call org.ofono /ril_0 org.ofono.ConnectionManager GetProperties; connman Technologies (the cellular technology appears once a modem has a SIM)', expectText: 'attached=true; connman lists a cellular technology (connected=true once the data context is up)',
			known: 'written before a SIM was available: the first run on a real SIM may need the expectation adjusted'},
		{id: 'cell.call', group: 'cellular', title: 'Voice call and SMS', kind: 'manual',
			open: 'org.webosports.app.testr', openLabel: 'Testr',
			how: 'Needs a SIM (Testr > Telephony shows the telephony state). Never run it from a script: it costs money and reaches real people. Expect carrier limits: the modem is IRadio 1.4 (gsm, umts, lte; no 5G), and there is no IMS stack in this container (RIL says "VoLTE Available=0"), so voice and SMS work only where the carrier still offers 2G/3G or circuit-switched fallback; data over LTE does not need it.'},

		/* -------------------------------------------------------------- location */
		{id: 'gnss.hal', group: 'location', title: 'Android GNSS HAL', kind: 'auto',
			run: {type: 'probe', probe: 'android_services'}, expect: {regex: '(android.hardware.gnss.IGnss/default)'},
			how: 'lxc-attach -n android -- /system/bin/service list | grep gnss', expectText: 'IGnss/default (AIDL) registered'},
		{id: 'gnss.nyx', group: 'location', title: 'webOS location binds the HAL', kind: 'auto',
			run: {type: 'shell', timeoutMs: 20000, cmd:
				"luna-send -n 1 luna://com.webos.service.location/getAllLocationHandlers '{}' >/dev/null 2>&1; sleep 3; " +
				'journalctl -b --no-pager -o cat | grep -E "NYXGPS_NO_HAL|Using GNSS HAL" | tail -1'},
			expect: {regex: 'Using GNSS HAL (\\S+)'},
			how: 'journalctl -b | grep -E "NYXGPS_NO_HAL|Using GNSS HAL" | tail -1   (the location service logs one of them each time it starts; any call starts it)',
			expectText: 'NYXGPS_HAL_FOUND Using GNSS HAL android.hardware.gnss.IGnss/default (AIDL v3)',
			known: 'NYXGPS_NO_HAL: nyx-modules-hybris had only a HIDL GNSS client and the Android 16 vendor offers only the AIDL IGnss: needs fixes/10 (gnss_aidl.c in nyxGpsMain.module)'},
		{id: 'gnss.engine', group: 'location', title: 'GNSS engine delivers satellites and NMEA', kind: 'auto', risk: 'gps',
			run: {type: 'shell', timeoutMs: 60000, cmd:
				'L=luna://com.webos.service.location; ' +
				"was=$(luna-send -n 1 -f $L/getState '{\"Handler\":\"gps\"}' 2>&1 | sed -n 's/.*\"state\": *\\([0-9]*\\).*/\\1/p'); " +
				"luna-send -n 1 $L/setState '{\"Handler\":\"gps\",\"state\":true}' >/dev/null 2>&1; " +
				"rm -f /tmp/hwtest-sat.out /tmp/hwtest-nmea.out; " +
				"(luna-send -i -f $L/getGpsSatelliteData '{\"subscribe\":true}' > /tmp/hwtest-sat.out 2>&1 &); " +
				"(luna-send -i -f $L/getNmeaData '{\"subscribe\":true}' > /tmp/hwtest-nmea.out 2>&1 &); sleep 20; pkill -x luna-send; " +
				"[ \"$was\" = 1 ] || luna-send -n 1 $L/setState '{\"Handler\":\"gps\",\"state\":false}' >/dev/null 2>&1; " +
				"echo \"nmea=$(grep -c returnValue /tmp/hwtest-nmea.out) sat_replies=$(grep -c visibleSatellites /tmp/hwtest-sat.out) " +
				"max_sats=$(grep visibleSatellites /tmp/hwtest-sat.out | awk -F: '{gsub(/[ ,]/,\"\",$2); if ($2+0>m) m=$2+0} END{print m+0}')\"; rm -f /tmp/hwtest-sat.out /tmp/hwtest-nmea.out"},
			evaluate: ({stdout}) => {
				const m = /nmea=(\d+) sat_replies=(\d+) max_sats=(\d+)/.exec(stdout);
				if (!m) { return {status: 'error', detail: stdout.trim().slice(0, 100)}; }
				const nmea = +m[1], sats = +m[3];
				if (nmea < 5) { return {status: 'fail', value: nmea + ' NMEA', detail: 'only ' + nmea + ' NMEA sentences in 20 s: the engine did not run'}; }
				return {status: sats > 0 ? 'pass' : 'warn', value: nmea + ' NMEA, ' + sats + ' sats',
					detail: nmea + ' NMEA sentences, up to ' + sats + ' satellites visible' + (sats > 0 ? '' : ' (none: antenna or sky?)')};
			},
			how: 'luna://com.webos.service.location: setState {Handler:gps,state:true}, subscribe getGpsSatelliteData and getNmeaData for 20 s, put the handler back as it was. Handler is capitalised; getState/setState/getLocationUpdates all take it',
			expectText: 'NMEA flowing (>= 5 sentences) and at least one satellite',
			known: 'no NMEA: the location service has no GNSS binding, see gnss.nyx'},
		{id: 'gnss.fix', group: 'location', title: 'Position fix', kind: 'manual',
			open: 'org.webosports.app.testr', openLabel: 'Testr',
			how: 'Outdoors with a clear sky: Messwerk > GNSS Satellites, Testr > Geolocation, or luna-send -i -f luna://com.webos.service.location/getLocationUpdates \'{"subscribe":true,"Handler":"gps"}\' (after setState Handler gps true; turn it off again after). A first fix can take minutes without assistance data.'},

		/* ------------------------------------------------------------------- usb */
		{id: 'usb.udc', group: 'usb', title: 'USB device controller', kind: 'auto',
			run: {type: 'shell', cmd: 'cat /sys/class/udc/*/state'}, expect: {regex: '^(configured|not attached|default|addressed|suspended)$'},
			how: 'cat /sys/class/udc/*/state', expectText: 'configured while a host is attached'},
		{id: 'usb.typec', group: 'usb', title: 'Type-C port', kind: 'auto',
			run: {type: 'shell', cmd: "for t in /sys/class/typec/port0; do echo \"data=$(cat $t/data_role) power=$(cat $t/power_role)\"; done"}, expect: {regex: 'data='},
			how: 'cat /sys/class/typec/port0/{data_role,power_role}', expectText: 'roles are shown as "host [device]"'},
		{id: 'usb.pdm', group: 'usb', title: 'Peripheral manager', kind: 'auto',
			run: {type: 'luna', uri: 'luna://com.webos.service.pdm/getAttachedNonStorageDeviceList', payload: {subscribe: false}},
			expect: {json: [{path: 'powerStatus', eq: 'normal', show: true}, {path: 'nonStorageDeviceList.0.deviceType'}]},
			how: "luna-send -n 1 -f luna://com.webos.service.pdm/getAttachedNonStorageDeviceList '{\"subscribe\":false}'", expectText: 'a device list and powerStatus normal (returnValue is false even when it works)'},
		{id: 'usb.otg', group: 'usb', title: 'USB host (OTG) device', kind: 'manual',
			how: 'Plug a USB-C OTG adapter with a keyboard or flash drive; it must show up in the peripheral manager.'},

		/* ----------------------------------------------------------------- power */
		{id: 'battery.sysfs', group: 'power', title: 'Fuel gauge', kind: 'auto',
			run: {type: 'shell', cmd: 'cat /sys/class/power_supply/battery/capacity'}, expect: {num: {re: '^(\\d+)', min: 1, max: 100, unit: '%'}},
			how: 'cat /sys/class/power_supply/battery/{capacity,status,health}', expectText: '1-100'},
		{id: 'battery.luna', group: 'power', title: 'webOS battery service', kind: 'auto',
			run: {type: 'probe', probe: 'battery'},
			expect: {json: [{path: 'percent', min: 1, max: 100, show: true, unit: '%'}, {path: 'health', eq: 'good'}]},
			how: "luna-send -n 1 -f luna://com.webos.service.battery/com/palm/power/batteryStatusQuery '{}'", expectText: 'percent, health good'},
		{id: 'battery.capacity', group: 'power', title: 'Battery wear', kind: 'auto',
			run: {type: 'probe', probe: 'battery'},
			evaluate: ({json}) => {
				if (!json || !json.capacity_full_mAh || !json.capacity_design_mAh) { return {status: 'fail', detail: 'no capacity data'}; }
				const r = json.capacity_full_mAh / json.capacity_design_mAh;
				return {status: r >= 0.8 ? 'pass' : (r >= 0.7 ? 'warn' : 'fail'), value: Math.round(r * 100) + '%',
					detail: json.capacity_full_mAh + ' of ' + json.capacity_design_mAh + ' mAh (' + Math.round(r * 100) + '% of design)'};
			},
			how: 'batteryStatusQuery: capacity_full_mAh / capacity_design_mAh', expectText: '>= 80% of design'},
		{id: 'battery.temp', group: 'power', title: 'Battery temperature', kind: 'auto',
			run: {type: 'probe', probe: 'battery'}, expect: {json: [{path: 'temperature_C', min: 0, max: 50, warnMax: 40, show: true, unit: 'C'}]},
			how: 'batteryStatusQuery: temperature_C', expectText: '0-40 C'},
		{id: 'charger.usb', group: 'power', title: 'Charger detection', kind: 'info',
			run: {type: 'luna', uri: 'luna://com.webos.service.battery/com/palm/power/chargerStatusQuery', payload: {}},
			expect: {json: [{path: 'USBConnected', show: true}]},
			how: "luna-send -n 1 -f luna://com.webos.service.battery/com/palm/power/chargerStatusQuery '{}'", expectText: 'USBConnected true with a cable'},
		{id: 'thermal.zones', group: 'power', title: 'Thermal zones in range', kind: 'auto',
			run: {type: 'shell', cmd: "cat /sys/class/thermal/thermal_zone*/temp | awk 'BEGIN{m=0} {if ($1>m) m=$1} END{print int(m/1000)}'"},
			expect: {num: {re: '^(\\d+)', min: 5, max: 70, warnMax: 45, unit: 'C'}},
			how: 'for z in /sys/class/thermal/thermal_zone*; do echo $(cat $z/type) $(cat $z/temp); done', expectText: 'hottest zone < 45 C idle'},
		{id: 'pm.governor', group: 'power', title: 'CPU governor', kind: 'auto',
			run: {type: 'shell', cmd: 'cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor'}, expect: {regex: '^(sched_pixel|schedutil)$'},
			how: 'cat /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor', expectText: 'sched_pixel'},
		{id: 'pm.sleepd', group: 'power', title: 'sleepd suspends on charger', kind: 'info',
			run: {type: 'shell', cmd: "grep suspend_with_charger /etc/default/sleepd.conf || echo 'suspend_with_charger unset'"},
			how: 'grep suspend_with_charger /etc/default/sleepd.conf', expectText: 'false = never suspends while a USB cable is attached (so a bench phone never sleeps)'},
		{id: 'pm.wakelocks', group: 'power', title: 'No stale wake locks', kind: 'auto',
			run: {type: 'shell', cmd: 'cat /sys/power/wake_lock'},
			evaluate: ({stdout}) => {
				const held = stdout.split(/\s+/).filter(Boolean);
				if (!held.length) { return {status: 'pass', detail: 'none held'}; }
				const other = held.filter(n => n !== 'luneos-adb');
				return other.length ? {status: 'fail', value: other.join(' '), detail: 'held: ' + other.join(' ')}
					: {status: 'warn', value: 'luneos-adb', detail: 'luneos-adb (USB debugging holds the system awake)'};
			},
			how: 'cat /sys/power/wake_lock', expectText: 'empty; luneos-adb alone is normal while USB debugging is on',
			known: 'the adb service wrapper takes the wake lock "luneos-adb", so a phone with adb enabled never suspends'},
		{id: 'pm.suspend', group: 'power', title: 'Suspend and resume (RTC wake)', kind: 'auto', risk: 'suspend',
			run: {type: 'shell', timeoutMs: 60000, cmd:
				'S=/sys/kernel/debug/suspend_stats; a=$(grep "^success:" $S | cut -d: -f2 | tr -d " "); ' +
				"luna-send -n 1 luna://com.palm.display/control/setState '{\"state\":\"off\"}' >/dev/null; sleep 4; " +
				'echo 0 > /sys/class/rtc/rtc0/wakealarm; echo +15 > /sys/class/rtc/rtc0/wakealarm; sync; echo mem > /sys/power/state; ' +
				'b=$(grep "^success:" $S | cut -d: -f2 | tr -d " "); ' +
				"luna-send -n 1 luna://com.palm.display/control/setState '{\"state\":\"on\"}' >/dev/null; echo \"suspends $a -> $b\""},
			expect: {regex: '^suspends (\\d+) -> '},
			evaluate: ({stdout}) => {
				const m = /suspends (\d+) -> (\d+)/.exec(stdout);
				if (!m) { return {status: 'fail', detail: 'no result'}; }
				return +m[2] > +m[1] ? {status: 'pass', value: m[1] + ' -> ' + m[2], detail: 'suspended and resumed'} : {status: 'fail', detail: 'did not suspend (stats ' + m[1] + ' -> ' + m[2] + '); see /sys/kernel/debug/suspend_stats'};
			},
			how: 'turn the display off first (the touch driver refuses to suspend while the screen is on), then: echo +15 > /sys/class/rtc/rtc0/wakealarm; echo mem > /sys/power/state; grep success /sys/kernel/debug/suspend_stats',
			expectText: 'success counter goes up; the phone is back within ~15 s (adb drops for a moment)',
			known: 'fts_pm_suspend returns -EBUSY while the screen is on; a wake IRQ from the modem mailbox/PMIC can cut a suspend short'},

		/* -------------------------------------------------------------- security */
		{id: 'sec.keymint', group: 'security', title: 'KeyMint (default + StrongBox)', kind: 'auto',
			run: {type: 'probe', probe: 'android_services'}, expect: {regex: 'IKeyMintDevice/default[\\s\\S]*IKeyMintDevice/strongbox'}, okText: 'default and strongbox registered',
			how: 'lxc-attach -n android -- /system/bin/service list | grep -i keymint', expectText: 'both registered'},
		{id: 'sec.gatekeeper', group: 'security', title: 'Gatekeeper and Weaver', kind: 'auto',
			run: {type: 'probe', probe: 'android_services'}, expect: {regex: 'IGatekeeper/default[\\s\\S]*IWeaver/default'}, okText: 'gatekeeper and weaver registered',
			how: 'lxc-attach -n android -- /system/bin/service list | grep -iE "gatekeeper|weaver"', expectText: 'both registered'},
		{id: 'sec.tdp', group: 'security', title: 'Trusty persist storage (tdp) readable', kind: 'auto',
			run: {type: 'shell', cmd: 'echo "bad=$(grep -cE \'load block [0-9]+ failed|mac mismatch\' /dev/trusty-log0) size=$(stat -c %s /mnt/vendor/persist/ss/0 2>/dev/null || echo 0)"'},
			evaluate: ({stdout}) => {
				const m = /bad=(\d+) size=(\d+)/.exec(stdout);
				if (!m) { return {status: 'error', detail: 'no output'}; }
				const bad = +m[1], size = +m[2];
				if (bad > 0) { return {status: 'fail', value: bad + ' errors', detail: bad + ' block errors in /dev/trusty-log0 (persist ss/0 is ' + size + ' bytes)'}; }
				if (size < 65536) { return {status: 'fail', detail: 'persist ss/0 is only ' + size + ' bytes'}; }
				return {status: 'pass', detail: 'no block errors, ss/0 ' + Math.round(size / 1024) + ' KiB'};
			},
			how: 'grep -E "load block|mac mismatch" /dev/trusty-log0 (a snapshot of the Trusty log ring; logcat rotates it out); ls -l /mnt/vendor/persist/ss/0', expectText: 'no block errors',
			known: 'tdp super block lives in RPMB (v2, root block 1810) but persist/ss/0 does not match it; Trusty never auto-clears tdp. See memory bluejay-google-udfps-calibration-tool'},

		/* ------------------------------------------------------------ biometrics */
		{id: 'fp.hal', group: 'biometrics', title: 'Goodix HAL running', kind: 'auto',
			run: {type: 'probe', probe: 'android_props'}, expect: {regex: 'init.svc.vendor.fingerprint-goodix\\]: \\[(running)\\]'},
			how: 'lxc-attach -n android -- getprop init.svc.vendor.fingerprint-goodix', expectText: 'running'},
		{id: 'fp.biomd', group: 'biometrics', title: 'biomd sees the sensor', kind: 'auto',
			run: {type: 'shell', cmd: 'busctl --system get-property io.FuriOS.Biomd /io/FuriOS/Biomd/Fingerprint io.FuriOS.Biomd.Fingerprint HardwareAvailable'}, expect: {regex: '^b (true)'},
			how: 'busctl --system get-property io.FuriOS.Biomd /io/FuriOS/Biomd/Fingerprint io.FuriOS.Biomd.Fingerprint HardwareAvailable', expectText: 'b true'},
		{id: 'fp.service', group: 'biometrics', title: 'webOS fingerprint service', kind: 'auto',
			run: {type: 'luna', uri: 'luna://com.webos.service.fingerprint/getStatus', payload: {}},
			expect: {json: [{path: 'returnValue', eq: true}, {path: 'available', eq: true}, {path: 'state', show: true}]},
			how: "luna-send -n 1 -f luna://com.webos.service.fingerprint/getStatus '{}'", expectText: 'available true'},
		{id: 'fp.mfg_data', group: 'biometrics', title: 'Factory calibration in mfg_data', kind: 'auto',
			run: {type: 'shell', cmd: 'dd if=/dev/sdd bs=1 skip=32768 count=4 2>/dev/null | hexdump -C | sed -n 1p'}, expect: {regex: '(11 ca 11 ca)'},
			how: "dd if=/dev/sdd bs=1 skip=32768 count=4 | hexdump -C  (magic 11 ca 11 ca; busybox od has no -A/-t). Install it with Google's: fastboot stage <id>.signed.cal; fastboot oem udfps update-cal", expectText: '11 ca 11 ca',
			known: 'empty until Google\'s udfps calibration was installed (2026-11-23)'},
		{id: 'fp.calibration', group: 'biometrics', title: 'Sensor calibration usable', kind: 'auto',
			run: {type: 'probe', probe: 'android_props'},
			evaluate: ({stdout}) => {
				const m = /vendor\.fingerprint\.init\.error\]: \[([^\]]*)\]/.exec(stdout);
				if (m && m[1]) { return {status: 'fail', value: m[1].replace(/^[\d: -]+/, ''), detail: m[1]}; }
				return {status: 'pass', detail: 'no init error'};
			},
			how: 'lxc-attach -n android -- getprop vendor.fingerprint.init.error', expectText: 'empty',
			known: 'GF_ERROR_CALIBRATION_NOT_READY: the TA cannot store its calibration objects because Trusty tdp is unusable (sec.tdp)'},
		{id: 'fp.enroll', group: 'biometrics', title: 'Enroll a finger', kind: 'manual',
			how: 'Settings > Fingerprint, or busctl --system call io.FuriOS.Biomd /io/FuriOS/Biomd/Fingerprint io.FuriOS.Biomd.Fingerprint Enroll s right-index-finger'},

		/* ---------------------------------------------------------------- software */
		{id: 'sw.compositor', group: 'software', title: 'Compositor running', kind: 'auto',
			run: {type: 'shell', cmd: 'systemctl is-active surface-manager-daemon'}, expect: {regex: '^(active)$'},
			how: 'systemctl status surface-manager-daemon', expectText: 'active',
			known: 'on some boots the first start hangs 90 s in hwcomposer open and systemd restarts it (UI appears at ~2 min)'},
		{id: 'sw.luna_services', group: 'software', title: 'Core Luna services on the bus', kind: 'auto',
			run: {type: 'shell', cmd: 'ls-monitor -l'},
			evaluate: ({stdout}) => {
				const need = ['com.webos.service.wifi', 'com.webos.service.connectionmanager', 'com.webos.service.bluetooth2', 'com.webos.service.battery',
					'com.webos.service.power', 'com.palm.display', 'com.palm.vibrate', 'com.webos.service.location', 'com.webos.service.nfc',
					'com.webos.service.fingerprint', 'com.webos.service.telephony', 'com.webos.service.ime', 'org.webosports.service.torch', 'com.webos.service.audio'];
				const missing = need.filter(n => !new RegExp('\\s' + n.replace(/\./g, '\\.') + '\\s').test(stdout));
				return missing.length ? {status: 'fail', detail: 'missing: ' + missing.join(', ')} : {status: 'pass', value: need.length + ' present', detail: need.length + ' services present'};
			},
			how: 'ls-monitor -l', expectText: 'all listed'},
		{id: 'sw.waydroid', group: 'software', title: 'Waydroid container service', kind: 'auto',
			run: {type: 'shell', timeoutMs: 20000, cmd: 'echo "service=$(systemctl is-active waydroid-container) $(waydroid status 2>&1 | tr "\\n\\t" "  " | cut -c1-90)"'},
			expect: {regex: '^(service=active)'},
			evaluate: ({stdout}) => {
				const ok = /^service=active/.test(stdout);
				const session = (/Session:\s+(\w+)/.exec(stdout) || [])[1] || '?';
				return {status: ok ? 'pass' : 'fail', value: 'session ' + session, detail: (ok ? 'container service active, session ' : 'container service not active, session ') + session};
			},
			how: 'systemctl is-active waydroid-container; waydroid status', expectText: 'service active (the session starts when an Android app is opened: STOPPED is normal when idle)',
			known: 'waydroid-net.sh failed on the missing CHECKSUM iptables target (fixed with "|| true", meta-webos-ports 3807a1ded)'},
		{id: 'sw.testr', group: 'software', title: 'Web API tests (Testr)', kind: 'manual', open: 'org.webosports.app.testr', openLabel: 'Testr',
			how: 'Testr is the webOS web-runtime test app (Enyo): HTML5 audio, telephony info, windowing, PalmBus subscriptions, notifications and the vibrate named effect, geolocation, camera, file APIs, responsive images, web components. All by eye, no pass/fail. Use it for the web side; this suite covers the hardware.'},
		{id: 'sw.apps', group: 'software', title: 'Applications installed', kind: 'info',
			run: {type: 'shell', cmd: 'ls /usr/palm/applications | wc -l'}, expect: {num: {re: '^(\\d+)', min: 10}},
			how: 'ls /usr/palm/applications | wc -l', expectText: '> 10'}
	]
};
