import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0
import "Status.js" as Status

/* The hardware keys. The service reads the key device (gpio_keys) and tells us. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window
    property var seen: ({})           // key name -> true once pressed
    property var held: ({})           // key name -> true while down
    property string info: "listening..."
    property var handle: null
    readonly property var keys: ["power", "volume up", "volume down"]

    title: test.title
    explanation: "The power key also blanks the screen: press it again to wake the phone."

    function allSeen() { return !!(seen["power"] && seen["volume up"] && seen["volume down"]); }
    function stateOf(k) { return held[k] ? "down" : (seen[k] ? "OK" : "waiting"); }
    function colorOf(k) { return held[k] ? Status.manual : (seen[k] ? Status.pass : Status.neutral); }

    Component.onCompleted: {
        handle = app.subscribe("watchInput", {name: "gpio_keys"}, function(r) {
            if (r.returnValue === false) { page.info = r.errorText || "no key device"; return; }
            if (r.subscribed) { page.info = "listening on " + r.device; return; }
            if (r.key === undefined) return;
            var s = Object.assign({}, page.seen), h = Object.assign({}, page.held);
            if (r.down) { s[r.key] = true; h[r.key] = true; } else { delete h[r.key]; }
            page.seen = s;
            page.held = h;
        }, function(e) { page.info = "service: " + JSON.stringify(e); });
    }
    Component.onDestruction: if (handle) handle.cancel()

    footer: VerdictBar {
        canPass: page.allSeen()
        note: page.allSeen() ? "" : "press all three keys"
        onVerdict: function(status) { page.app.finish(page.test.id, status) }
    }

    SettingsPageContent {
        FormGroup {
            title: "Keys"
            StatRow { label: "Power"; value: page.stateOf("power"); valueColor: page.colorOf("power") }
            StatRow { label: "Volume up"; value: page.stateOf("volume up"); valueColor: page.colorOf("volume up") }
            StatRow { label: "Volume down"; value: page.stateOf("volume down"); valueColor: page.colorOf("volume down") }
        }
        ExplanationText { text: page.info }
    }
}
