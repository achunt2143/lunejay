import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* Short, medium, long and a pattern. Each must be felt, and the case must not rattle. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window
    property string note: "tap a pattern"

    title: test.title
    explanation: "If it only works through 'evdev', the webOS vibrate service is broken but the motor is fine."

    function buzz(ms) {
        app.action("vibrate", {ms: ms}, function(r) {
            page.note = r.ok ? ("vibrated " + ms + " ms through " + r.path) : ("failed: " + (r.detail || r.note || "?"));
        });
    }
    function pattern(list) {
        // pulses and pauses, in ms, played one after the other
        var i = 0;
        function next() {
            if (i >= list.length) return;
            var ms = list[i++];
            if (i % 2 === 1) { app.action("vibrate", {ms: ms}, function() { next(); }); }
            else { gap.interval = ms; gap.cb = next; gap.restart(); }
        }
        next();
    }
    Timer { id: gap; property var cb: null; onTriggered: if (cb) cb() }

    footer: VerdictBar {
        onVerdict: function(status) { page.app.finish(page.test.id, status) }
    }

    SettingsPageContent {
        GroupBox {
            width: parent.width
            title: "Patterns"
            Column {
                width: parent.width
                spacing: Units.gu(1)
                Button { width: parent.width; text: "Short tick (40 ms)"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.buzz(40) }
                Button { width: parent.width; text: "Medium (200 ms)"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.buzz(200) }
                Button { width: parent.width; text: "Long (700 ms)"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.buzz(700) }
                Button { width: parent.width; text: "Double pulse"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.pattern([80, 120, 80]) }
                Button { width: parent.width; text: "Triple pulse"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.pattern([60, 100, 60, 100, 60]) }
            }
        }
        ExplanationText { text: page.note }
    }
}
