import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import LunaNext.Common 0.1
import LuneOS.Components 1.0
import LuneOS.Forms 1.0
import "Status.js" as Status

/* One area on the home page: its name, and how it stands. */
ItemDelegate {
    id: row
    property var group
    property int rowIndex: 0
    property int rowCount: 1
    readonly property var app: Window.window
    readonly property var st: app.groupStats(group.id)
    readonly property string summary: st.fail > 0 ? (st.fail + " fail")
                                      : st.warn > 0 ? (st.warn + " warning" + (st.warn === 1 ? "" : "s"))
                                      : st.todo > 0 ? (st.pass + " pass, " + st.todo + " to do")
                                      : (st.pass > 0 ? "All pass" : "-")

    height: Units.gu(6)

    RowLayout {
        anchors.fill: parent
        anchors.leftMargin: Units.gu(1)
        anchors.rightMargin: Units.gu(1)
        spacing: Units.gu(1)
        Label {
            Layout.fillWidth: true
            text: row.group.title
            elide: Text.ElideRight
            color: Colors.text
            font.pixelSize: FontUtils.sizeToPixels("medium")
        }
        Label {
            text: row.summary
            color: Status.color(row.st.worst)
            font.bold: true
            font.pixelSize: FontUtils.sizeToPixels("small")
        }
    }
    ListDelegateSeparator {
        anchors.fill: parent
        index: row.rowIndex
        count: row.rowCount
    }
}
