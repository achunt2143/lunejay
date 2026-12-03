import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* What failed, a report file to share, and the tests that are not run by default. */
AppPage {
    id: page
    readonly property var app: Window.window
    property string saved: ""

    title: "Report"

    readonly property var problems: {
        var out = [];
        for (var i = 0; i < app.tests.length; i++) {
            var t = app.tests[i], r = app.resultOf(t.id);
            if (r && (r.status === "fail" || r.status === "warn" || r.status === "error")) out.push(t);
        }
        return out;
    }

    SettingsPageContent {
        GroupBox {
            width: parent.width
            title: page.problems.length + " need a look"
            Column {
                width: parent.width
                Repeater {
                    model: page.problems
                    delegate: TestRow {
                        width: parent.width
                        test: modelData
                        rowIndex: index
                        rowCount: page.problems.length
                        enabled: false
                    }
                }
                Label {
                    visible: page.problems.length === 0
                    width: parent.width
                    padding: Units.gu(1)
                    text: "Nothing failed. Run the tests first if this looks too good."
                    wrapMode: Text.WordWrap
                    color: Colors.secondaryText
                    font.pixelSize: FontUtils.sizeToPixels("small")
                }
            }
        }
        Button {
            width: parent.width
            text: "Save report file"
            LuneOSButton.mainColor: LuneOSButton.affirmativeColor
            onClicked: page.app.action("report", {}, function(r) { page.saved = r.ok ? r.path : ("failed: " + (r.detail || "?")); })
        }
        ExplanationText { visible: page.saved !== ""; text: page.saved + "  (adb pull it)" }
        Button {
            width: parent.width
            text: "Run risky tests too"
            enabled: !page.app.running
            LuneOSButton.mainColor: LuneOSButton.negativeColor
            onClicked: { page.app.runSelect("all", true); page.StackView.view.pop(); }
        }
        ExplanationText { text: "Risky tests blink the display, buzz, play a tone and suspend the phone for a moment: adb drops and comes back." }
    }
}
