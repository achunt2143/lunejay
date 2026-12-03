import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* The raw backlight, 1..max, on a curve that feels even to the eye. The value in
   force when the page opened is put back on leaving. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window
    property int maxValue: 4095
    property int original: -1
    property real pos: 50            // 0..100 on the slider
    property int value: 1

    title: test.title
    explanation: "The screen must dim and brighten smoothly, with no flicker at the low end."

    function valueAt(p) { return Math.max(1, Math.round(maxValue * Math.pow(p / 100, 2.2))); }
    function apply() { app.action("backlight", {value: value}); }
    function restore() { if (original > 0) app.action("backlight", {value: original}); }
    function setPos(p) { pos = p; value = valueAt(p); apply(); }

    Component.onCompleted: {
        app.action("backlight", {}, function(r) {
            if (r.ok) { maxValue = r.max; original = r.value; pos = 100 * Math.pow(r.value / r.max, 1 / 2.2); value = r.value; }
        });
    }
    Component.onDestruction: restore()
    Timer { id: throttle; interval: 120; onTriggered: page.apply() }

    footer: VerdictBar {
        onVerdict: function(status) { page.restore(); page.app.finish(page.test.id, status) }
    }

    SettingsPageContent {
        FormGroup {
            title: "Backlight"
            StatRow { label: "Raw value"; value: page.value + " of " + page.maxValue; bold: false }
            LabelAndSlider {
                label: "Brightness"
                from: 1
                to: 100
                stepSize: 1
                value: page.pos
                format: function(v) { return Math.round(v) + "%"; }
                onMoved: function(v) { page.pos = v; page.value = page.valueAt(v); throttle.restart(); }
            }
        }
        Row {
            spacing: Units.gu(1)
            width: parent.width
            Button { width: (parent.width - Units.gu(2)) / 3; text: "Minimum"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.setPos(2) }
            Button { width: (parent.width - Units.gu(2)) / 3; text: "Half"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.setPos(50) }
            Button { width: (parent.width - Units.gu(2)) / 3; text: "Maximum"; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.setPos(100) }
        }
    }
}
