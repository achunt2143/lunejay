import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* The bottom bar of an interactive test: what did the person see, hear, feel? */
Rectangle {
    id: bar
    property bool canPass: true
    property string note: ""
    signal verdict(string status)

    implicitHeight: Units.gu(7) + (note !== "" ? Units.gu(2.4) : 0)
    color: Colors.footerBackground

    HorizontalSeparator {
        anchors.top: parent.top
        width: parent.width
    }
    Label {
        anchors.top: parent.top
        anchors.topMargin: Units.gu(0.7)
        anchors.horizontalCenter: parent.horizontalCenter
        visible: bar.note !== ""
        text: bar.note
        color: Colors.secondaryText
        font.pixelSize: FontUtils.sizeToPixels("small")
    }
    Row {
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: parent.bottom
        anchors.bottomMargin: Units.gu(1)
        spacing: Units.gu(1)
        Button {
            width: Units.gu(15)
            text: "Pass"
            enabled: bar.canPass
            LuneOSButton.mainColor: LuneOSButton.affirmativeColor
            onClicked: bar.verdict("pass")
        }
        Button {
            width: Units.gu(15)
            text: "Fail"
            LuneOSButton.mainColor: LuneOSButton.negativeColor
            onClicked: bar.verdict("fail")
        }
        Button {
            width: Units.gu(11)
            text: "Skip"
            LuneOSButton.mainColor: LuneOSButton.secondaryColor
            onClicked: bar.verdict("skip")
        }
    }
}
