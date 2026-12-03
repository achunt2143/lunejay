import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Components 1.0
import LuneOS.Forms 1.0
import "Status.js" as Status

AppPage {
    id: page
    readonly property var app: Window.window
    readonly property var totals: app.overall()

    title: "Hardware Test"
    explanation: "Automatic tests run by themselves; the others need you. Testr covers the web APIs."

    SettingsPageContent {
        StatusNotice {
            visible: page.app.banner !== ""
            width: parent.width
            title: "Something went wrong"
            text: page.app.banner
            onDismissed: page.app.banner = ""
        }

        FormGroup {
            title: page.app.loaded ? (page.app.tests.length + " tests in " + page.app.groups.length + " areas") : "Connecting to the test service..."
            StatRow { label: "Passed"; value: page.totals.pass; valueColor: Status.pass }
            StatRow { label: "Warnings"; value: page.totals.warn; valueColor: Status.warn }
            StatRow { label: "Failed"; value: page.totals.fail; valueColor: Status.fail }
            StatRow { label: "To do"; value: page.totals.todo; valueColor: Status.neutral }
        }

        Column {
            width: parent.width
            spacing: Units.gu(1)

            Label {
                visible: page.app.running
                text: "Running " + page.app.runDone + " of " + page.app.runTotal + "..."
                color: Colors.secondaryText
                font.pixelSize: FontUtils.sizeToPixels("small")
            }
            ProgressBar {
                visible: page.app.running
                width: parent.width
                from: 0
                to: Math.max(1, page.app.runTotal)
                value: page.app.runDone
            }
            Button {
                width: parent.width
                text: page.app.running ? "Running..." : "Run all automatic tests"
                enabled: page.app.loaded && !page.app.running
                LuneOSButton.mainColor: LuneOSButton.affirmativeColor
                onClicked: page.app.runSelect("all", false)
            }
            Button {
                width: parent.width
                text: "Report"
                enabled: page.app.loaded
                LuneOSButton.mainColor: LuneOSButton.secondaryColor
                onClicked: page.StackView.view.push(Qt.resolvedUrl("ReportPage.qml"))
            }
        }

        GroupBox {
            width: parent.width
            title: "Areas"
            Column {
                width: parent.width
                Repeater {
                    model: page.app.groups
                    delegate: AreaRow {
                        width: parent.width
                        group: modelData
                        rowIndex: index
                        rowCount: page.app.groups.length
                        onClicked: page.StackView.view.push(Qt.resolvedUrl("GroupPage.qml"), {group: modelData})
                    }
                }
            }
        }

        GroupBox {
            width: parent.width
            title: "Related"
            Column {
                width: parent.width
                ItemDelegate {
                    id: testrRow
                    width: parent.width
                    height: Units.gu(6)
                    onClicked: page.app.launchApp("org.webosports.app.testr")
                    Label {
                        anchors.left: parent.left
                        anchors.leftMargin: Units.gu(1)
                        anchors.verticalCenter: parent.verticalCenter
                        text: "Testr: web API tests"
                        color: Colors.text
                        font.pixelSize: FontUtils.sizeToPixels("medium")
                    }
                }
            }
        }
    }
}
