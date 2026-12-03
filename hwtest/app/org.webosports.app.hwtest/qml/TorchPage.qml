import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0
import "Status.js" as Status

/* The flash LED through torchd. Switched off again when the page closes. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window
    property bool on: false
    property string note: "tap the button"

    title: test.title

    function set(v) {
        app.action("torch", {on: v}, function(r) {
            if (r.ok) { page.on = v; page.note = v ? "torch on" : "torch off"; }
            else page.note = "failed: " + (r.detail || "no torch");
        });
    }
    Component.onDestruction: if (on) app.action("torch", {on: false})

    footer: VerdictBar {
        onVerdict: function(status) { page.set(false); page.app.finish(page.test.id, status) }
    }

    SettingsPageContent {
        FormGroup {
            title: "Flash LED"
            StatRow { label: "State"; value: page.on ? "ON" : "off"; valueColor: page.on ? Status.warn : Colors.text }
        }
        Button {
            width: parent.width
            text: page.on ? "Turn off" : "Turn on"
            LuneOSButton.mainColor: page.on ? LuneOSButton.negativeColor : LuneOSButton.affirmativeColor
            onClicked: page.set(!page.on)
        }
        ExplanationText { text: page.note }
        StatusNotice {
            visible: page.note.indexOf("failed") === 0
            width: parent.width
            title: "Torch not available"
            text: "The flash is switched through the camera HAL by halium-torch-bridge. Check that service is running and that torch_path in /etc/nyx.conf is /run/torch-bridge/switch."
            onDismissed: visible = false
        }
    }
}
