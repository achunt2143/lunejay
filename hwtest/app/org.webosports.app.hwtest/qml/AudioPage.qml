import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* Speaker: tones at a chosen stream volume. Microphone: a level meter, and a loopback
   that records a few seconds and plays them back. Nothing recorded leaves /tmp. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window
    property int volume: 30
    property string note: "pick a tone"
    property real rms: 0
    property real peak: 0
    property bool busy: false

    title: test.title
    explanation: "A quiet room still reads an rms above 60. Zero means the microphone is dead."

    function tone(f) {
        busy = true;
        note = "playing " + f + " Hz at " + volume + "%";
        app.action("tone", {freq: f, ms: 700, volume: volume}, function(r) {
            busy = false;
            note = r.ok ? ("played " + f + " Hz") : ("failed: " + (r.detail || "?"));
        });
    }
    function listen() {
        busy = true;
        note = "recording 2 s, make some noise...";
        app.action("mic", {ms: 2000}, function(r) {
            busy = false;
            if (r.ok) { rms = r.rms; peak = r.peak; note = "heard rms " + r.rms + ", peak " + r.peak; }
            else note = "failed: " + (r.detail || "?");
        });
    }
    function loop() {
        busy = true;
        note = "speak for 3 s, then listen...";
        app.action("loopback", {ms: 3000, volume: volume}, function(r) {
            busy = false;
            note = r.ok ? "played back what the microphone heard" : ("failed: " + (r.detail || "?"));
        });
    }

    footer: VerdictBar {
        onVerdict: function(status) { page.app.finish(page.test.id, status) }
    }

    SettingsPageContent {
        FormGroup {
            title: "Speaker"
            LabelAndSlider {
                label: "Volume"
                from: 5
                to: 100
                stepSize: 1
                value: page.volume
                format: function(v) { return Math.round(v) + "%"; }
                onMoved: function(v) { page.volume = v; }
            }
        }
        Row {
            width: parent.width
            spacing: Units.gu(1)
            Button { width: (parent.width - Units.gu(3)) / 4; text: "100 Hz"; enabled: !page.busy; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.tone(100) }
            Button { width: (parent.width - Units.gu(3)) / 4; text: "440 Hz"; enabled: !page.busy; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.tone(440) }
            Button { width: (parent.width - Units.gu(3)) / 4; text: "1 kHz"; enabled: !page.busy; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.tone(1000) }
            Button { width: (parent.width - Units.gu(3)) / 4; text: "4 kHz"; enabled: !page.busy; LuneOSButton.mainColor: LuneOSButton.secondaryColor; onClicked: page.tone(4000) }
        }
        FormGroup {
            title: "Microphone"
            StatRow { label: "Level (rms)"; value: page.rms > 0 ? page.rms : "-"; bold: false }
            Item {
                width: parent.width
                height: Units.gu(5)
                ProgressBar {
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.verticalCenter: parent.verticalCenter
                    from: 0
                    to: 20000
                    value: page.peak
                }
            }
        }
        Button {
            width: parent.width
            text: "Measure 2 seconds"
            enabled: !page.busy
            LuneOSButton.mainColor: LuneOSButton.secondaryColor
            onClicked: page.listen()
        }
        Button {
            width: parent.width
            text: "Speak and hear yourself"
            enabled: !page.busy
            LuneOSButton.mainColor: LuneOSButton.secondaryColor
            onClicked: page.loop()
        }
        ExplanationText { text: page.note }
    }
}
