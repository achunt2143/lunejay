import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* A manual test without a page of its own: what to do, then the verdict. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window

    title: test.title
    footer: VerdictBar {
        onVerdict: function(status) { page.app.finish(page.test.id, status) }
    }

    SettingsPageContent {
        FormGroup {
            title: "What to do"
            Label {
                width: parent.width
                topPadding: Units.gu(1)
                bottomPadding: Units.gu(1)
                text: page.test.how
                wrapMode: Text.WordWrap
                color: Colors.text
                font.pixelSize: FontUtils.sizeToPixels("medium")
            }
        }
        StatusNotice {
            visible: page.test.known !== ""
            width: parent.width
            title: "Known problem"
            text: page.test.known
            onDismissed: visible = false
        }
        Button {
            visible: page.test.open !== undefined && page.test.open !== ""
            width: parent.width
            text: "Open " + (page.test.openLabel || page.test.open || "")
            LuneOSButton.mainColor: LuneOSButton.secondaryColor
            onClicked: page.app.launchApp(page.test.open)
        }
    }
}
