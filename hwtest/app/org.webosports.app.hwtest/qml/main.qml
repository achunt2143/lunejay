/*
 * Hardware Test: a test menu for a LuneOS device, in the LuneOS look of Settings,
 * System Monitor and Messwerk (LuneOS.Forms).
 *
 * The tests themselves live in the service (org.webosports.service.hwtest,
 * catalog/tests.js) and run just as well from a shell with luneos-hwtest. The
 * app is the face of it: a list of areas, a run-everything button, and the
 * interactive pages for what only a person can judge (screen, finger, ear).
 */

import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0

import LunaNext.Common 0.1
import LuneOS.Service 1.0
import LuneOS.Forms 1.0

import "Status.js" as Status

AppWindow {
    id: root

    title: "Hardware Test"
    icon: Qt.resolvedUrl("../icon.png")
    initialPage: Qt.resolvedUrl("HomePage.qml")
    showBack: true

    readonly property string uri: "luna://org.webosports.service.hwtest/"

    property var groups: []
    property var tests: []
    property var results: ({})
    property string banner: ""
    property bool loaded: false
    property bool running: false
    property int runDone: 0
    property int runTotal: 0
    property var runCall: null
    property bool launchHandled: false

    LunaService {
        id: svc
        name: "org.webosports.app.hwtest"
    }

    /* One call to the service. fail gets the error reply; without one the banner says what went wrong. */
    function call(method, params, ok, fail) {
        svc.call(uri + method, JSON.stringify(params || {}),
            function(m) {
                var r = {};
                try { r = JSON.parse(m.payload); } catch (e) { r = {returnValue: false, errorText: "unreadable reply"}; }
                if (r.returnValue === false) {
                    if (fail) fail(r); else root.banner = method + ": " + (r.errorText || "failed");
                } else if (ok) {
                    ok(r);
                }
            },
            function(e) {
                if (fail) fail(e); else root.banner = method + ": " + JSON.stringify(e);
            });
    }

    function reload() {
        call("getCatalog", {}, function(r) {
            groups = r.groups;
            tests = r.tests;
            results = r.results || {};
            loaded = true;
            banner = "";
            openLaunchPage();
        });
    }

    /* The parameters the app was launched with: {"page": "group:display"} and the like. */
    function launchParams() {
        var args = Qt.application.arguments;
        for (var i = args.length - 1; i >= 0; i--) {
            if (args[i].charAt(0) === "{") {
                try { return JSON.parse(args[i]).params || {}; } catch (e) { return {}; }
            }
        }
        return {};
    }

    /* Open straight onto a page, for `luneos-hwtest open <spec>`: group:<id>, test:<id>, report, run:<select>. */
    function openLaunchPage() {
        if (launchHandled) return;
        launchHandled = true;
        var spec = String(launchParams().page || "");
        if (spec === "") return;
        var kind = spec.split(":")[0], arg = spec.substring(kind.length + 1);
        var g = null, t = null, i;
        if (kind === "group") {
            for (i = 0; i < groups.length; i++) if (groups[i].id === arg) g = groups[i];
            if (g) pageStack.push(Qt.resolvedUrl("GroupPage.qml"), {group: g});
        } else if (kind === "test") {
            for (i = 0; i < tests.length; i++) if (tests[i].id === arg) t = tests[i];
            if (t) {
                for (i = 0; i < groups.length; i++) if (groups[i].id === t.group) g = groups[i];
                if (g) pageStack.push(Qt.resolvedUrl("GroupPage.qml"), {group: g});
                if (t.kind === "manual") openTest(t);
            }
        } else if (kind === "report") {
            pageStack.push(Qt.resolvedUrl("ReportPage.qml"));
        } else if (kind === "run") {
            runSelect(arg || "all", false);
        }
    }

    function statusOf(id) {
        return results[id] ? results[id].status : "untested";
    }

    function resultOf(id) {
        return results[id] || null;
    }

    function testsOf(group) {
        return tests.filter(function(t) { return t.group === group; });
    }

    /* What an area shows. A manual test nobody has done yet counts as todo. */
    function groupStats(group) {
        var s = {pass: 0, warn: 0, fail: 0, todo: 0, total: 0, worst: "untested"};
        var list = [];
        var ts = testsOf(group);
        for (var i = 0; i < ts.length; i++) {
            var st = statusOf(ts[i].id);
            list.push(st);
            s.total++;
            if (st === "pass") s.pass++;
            else if (st === "warn") s.warn++;
            else if (st === "fail" || st === "error") s.fail++;
            else if (st !== "skip") s.todo++;
        }
        s.worst = Status.worst(list);
        return s;
    }

    function overall() {
        var s = {pass: 0, warn: 0, fail: 0, todo: 0, total: tests.length};
        for (var i = 0; i < tests.length; i++) {
            var st = statusOf(tests[i].id);
            if (st === "pass") s.pass++;
            else if (st === "warn") s.warn++;
            else if (st === "fail" || st === "error") s.fail++;
            else if (st !== "skip") s.todo++;
        }
        return s;
    }

    function setResult(id, status, note) {
        var o = Object.assign({}, results);
        o[id] = {status: status, detail: note || "by hand", at: new Date().toISOString()};
        results = o;
        call("setResult", {id: id, status: status, note: note || ""});
    }

    /* A person's verdict on an interactive test, then back to the list. */
    function finish(id, status) {
        setResult(id, status, "by hand");
        pageStack.pop();
    }

    function runTest(id, done) {
        call("runTest", {id: id}, function(r) {
            var o = Object.assign({}, results);
            o[r.result.id] = r.result;
            results = o;
            if (done) done(r.result);
        }, function(e) {
            banner = id + ": " + (e.errorText || JSON.stringify(e));
            if (done) done(null);
        });
    }

    /* select: "all", a group id, or ids "a,b". The service streams the results back. */
    function runSelect(select, risky) {
        if (running) return;
        running = true;
        runDone = 0;
        runTotal = 0;
        banner = "";
        runCall = svc.subscribe(uri + "run", JSON.stringify({select: select, includeRisky: !!risky, subscribe: true}),
            function(m) {
                var r = {};
                try { r = JSON.parse(m.payload); } catch (e) { return; }
                if (r.returnValue === false) {
                    banner = r.errorText || "run failed";
                    running = false;
                    return;
                }
                if (r.count !== undefined) runTotal = r.count;
                if (r.result) {
                    var o = Object.assign({}, results);
                    o[r.result.id] = r.result;
                    results = o;
                    runDone++;
                }
                if (r.done) {
                    running = false;
                    if (runCall) runCall.cancel();
                    runCall = null;
                }
            },
            function(e) {
                banner = "run: " + JSON.stringify(e);
                running = false;
            });
    }

    /* A subscription to one of the service's streaming methods; the handle has cancel(). */
    function subscribe(method, params, onReply, onError) {
        var p = Object.assign({}, params || {}, {subscribe: true});
        return svc.subscribe(uri + method, JSON.stringify(p),
            function(m) {
                var r = {};
                try { r = JSON.parse(m.payload); } catch (e) { return; }
                onReply(r);
            },
            function(e) { if (onError) onError(e); });
    }

    /* A device action (vibrate, tone, mic, torch, ...), see engine/hwtest.js. */
    function action(name, params, done) {
        call("action", {name: name, params: params || {}}, function(r) { if (done) done(r); },
            function(e) { if (done) done({ok: false, detail: e.errorText || JSON.stringify(e)}); });
    }

    /* Start another app, e.g. Testr. */
    function launchApp(id) {
        svc.call("luna://com.webos.service.applicationmanager/launch", JSON.stringify({id: id}),
            function(m) {}, function(e) { banner = "launch " + id + ": " + JSON.stringify(e); });
    }

    function openTest(t) {
        var page = "InfoPage.qml";
        var props = {test: t};
        switch (t.id) {
        case "display.lcd": page = "LcdPage.qml"; break;
        case "display.brightness": page = "BrightnessPage.qml"; break;
        case "touch.draw": page = "TouchPage.qml"; props.mode = "draw"; break;
        case "touch.multi": page = "TouchPage.qml"; props.mode = "multi"; break;
        case "touch.edges": page = "TouchPage.qml"; props.mode = "edges"; break;
        case "buttons.keys": page = "ButtonsPage.qml"; break;
        case "haptics.feel": page = "HapticsPage.qml"; break;
        case "audio.hear": page = "AudioPage.qml"; break;
        case "sensors.live": page = "SensorsPage.qml"; break;
        case "torch.light": page = "TorchPage.qml"; break;
        }
        pageStack.push(Qt.resolvedUrl(page), props);
    }

    Component.onCompleted: reload()
}
