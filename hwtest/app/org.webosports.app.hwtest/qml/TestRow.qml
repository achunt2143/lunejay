import QtQuick
import QtQuick.Controls
import LunaNext.Common 0.1
import LuneOS.Components 1.0
import LuneOS.Forms 1.0
import "Status.js" as Status

/* One test: tap an automatic one to run it, a manual one to open its page. */
ItemDelegate {
    id: row
    property var test
    property int rowIndex: 0
    property int rowCount: 1
    property bool busy: false
    readonly property var app: Window.window
    readonly property var res: app.resultOf(test.id)
    readonly property string st: res ? res.status : (test.kind === "manual" ? "manual" : "untested")
    readonly property bool problem: st === "fail" || st === "warn" || st === "error"

    height: Math.max(Units.gu(6), texts.height + Units.gu(2))
    enabled: !busy && !app.running

    Column {
        id: texts
        anchors.left: parent.left
        anchors.leftMargin: Units.gu(1)
        anchors.right: state.left
        anchors.rightMargin: Units.gu(1)
        anchors.verticalCenter: parent.verticalCenter
        spacing: Units.gu(0.2)

        Label {
            width: parent.width
            text: row.test.title + (row.test.risk !== "none" ? "  (" + row.test.risk + ")" : "")
            wrapMode: Text.WordWrap
            color: Colors.text
            font.pixelSize: FontUtils.sizeToPixels("medium")
        }
        Label {
            visible: text !== ""
            width: parent.width
            text: row.res && row.res.detail ? row.res.detail : (row.test.kind === "manual" ? "tap to start" : "tap to run")
            wrapMode: Text.WordWrap
            color: Colors.secondaryText
            font.pixelSize: FontUtils.sizeToPixels("small")
        }
        Label {
            visible: row.problem && row.test.known !== ""
            width: parent.width
            text: "Known: " + row.test.known
            wrapMode: Text.WordWrap
            color: Colors.noticeText
            font.italic: true
            font.pixelSize: FontUtils.sizeToPixels("small")
        }
    }
    Label {
        id: state
        anchors.right: parent.right
        anchors.rightMargin: Units.gu(1)
        anchors.verticalCenter: parent.verticalCenter
        visible: !row.busy
        text: Status.label(row.st)
        color: Status.color(row.st)
        font.bold: true
        font.pixelSize: FontUtils.sizeToPixels("small")
    }
    BusyIndicator {
        anchors.right: parent.right
        anchors.rightMargin: Units.gu(1)
        anchors.verticalCenter: parent.verticalCenter
        width: Units.gu(4)
        height: width
        running: row.busy
        visible: row.busy
    }
    ListDelegateSeparator {
        anchors.fill: parent
        index: row.rowIndex
        count: row.rowCount
    }
}
