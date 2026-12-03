import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Components 1.0
import LuneOS.Forms 1.0

/* The tests of one area: tap an automatic one to run it, a manual one to open its page. */
AppPage {
    id: page
    property var group
    property string busyId: ""
    readonly property var app: Window.window
    readonly property var autoTests: app.testsOf(group.id).filter(function(t) { return t.kind !== "manual"; })
    readonly property var manualTests: app.testsOf(group.id).filter(function(t) { return t.kind === "manual"; })

    title: group.title

    headerAction: Component {
        Button {
            text: page.app.running ? "Running..." : "Run all"
            enabled: !page.app.running && page.busyId === ""
            LuneOSButton.mainColor: LuneOSButton.affirmativeColor
            onClicked: page.app.runSelect(page.group.id, false)
        }
    }

    SettingsPageContent {
        GroupBox {
            visible: page.autoTests.length > 0
            width: parent.width
            title: "Automatic"
            Column {
                width: parent.width
                Repeater {
                    model: page.autoTests
                    delegate: TestRow {
                        width: parent.width
                        test: modelData
                        rowIndex: index
                        rowCount: page.autoTests.length
                        busy: page.busyId === modelData.id
                        onClicked: {
                            page.busyId = modelData.id;
                            page.app.runTest(modelData.id, function() { page.busyId = ""; });
                        }
                    }
                }
            }
        }
        GroupBox {
            visible: page.manualTests.length > 0
            width: parent.width
            title: "Needs a person"
            Column {
                width: parent.width
                Repeater {
                    model: page.manualTests
                    delegate: TestRow {
                        width: parent.width
                        test: modelData
                        rowIndex: index
                        rowCount: page.manualTests.length
                        onClicked: page.app.openTest(modelData)
                    }
                }
            }
        }
    }
}
