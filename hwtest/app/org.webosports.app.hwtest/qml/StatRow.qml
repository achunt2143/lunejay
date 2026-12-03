import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* LabelAndValue, with a colour for the value. */
Item {
    id: row
    property alias label: labelName.text
    property alias value: labelValue.text
    property color valueColor: Colors.text
    property bool bold: true

    width: parent ? parent.width : implicitWidth
    height: Units.gu(6)
    implicitHeight: Units.gu(6)

    Label {
        id: labelName
        anchors.left: parent.left
        anchors.verticalCenter: parent.verticalCenter
        font.pixelSize: FontUtils.sizeToPixels("16pt")
    }
    Label {
        id: labelValue
        anchors.left: labelName.right
        anchors.leftMargin: Units.gu(1)
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        horizontalAlignment: Text.AlignRight
        elide: Text.ElideRight
        color: row.valueColor
        font.bold: row.bold
        font.pixelSize: FontUtils.sizeToPixels("16pt")
    }
}
