import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/* Full-screen colours, a grey ramp, colour bars and a grid: dead pixels, tint, banding. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window
    property int step: 0
    readonly property int lastStep: 7
    readonly property var names: ["red", "green", "blue", "white", "black", "grey ramp", "colour bars", "grid"]
    readonly property var solid: ["#ff0000", "#00ff00", "#0000ff", "#ffffff", "#000000"]
    property real savedHeader: -1

    title: test.title

    // The patterns need the whole card: hide the header until the question at the end.
    function fullScreen(on) {
        if (on) {
            if (savedHeader < 0) savedHeader = app.headerHeight;
            app.header.visible = false;
            app.headerHeight = 0;
        } else if (savedHeader >= 0) {
            app.headerHeight = savedHeader;
            app.header.visible = true;
            savedHeader = -1;
        }
    }
    Component.onCompleted: fullScreen(true)
    Component.onDestruction: fullScreen(false)
    onStepChanged: fullScreen(step <= lastStep)

    background: Rectangle {
        color: page.step < 5 ? page.solid[page.step] : (page.step > page.lastStep ? Colors.pageBackground : "#000000")
    }

    // 5: grey ramp
    Rectangle {
        visible: page.step === 5
        anchors.fill: parent
        gradient: Gradient {
            orientation: Gradient.Vertical
            GradientStop { position: 0.0; color: "#000000" }
            GradientStop { position: 1.0; color: "#ffffff" }
        }
    }
    // 6: colour bars
    Row {
        visible: page.step === 6
        anchors.fill: parent
        Repeater {
            model: ["#ffffff", "#ffff00", "#00ffff", "#00ff00", "#ff00ff", "#ff0000", "#0000ff", "#000000"]
            Rectangle { width: page.width / 8; height: page.height; color: modelData }
        }
    }
    // 7: grid, one pixel lines every 60 px: geometry and edge-to-edge coverage
    Canvas {
        visible: page.step === 7
        anchors.fill: parent
        onPaint: {
            var ctx = getContext("2d");
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, width, height);
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (var x = 0.5; x < width; x += 60) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
            for (var y = 0.5; y < height; y += 60) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
            ctx.rect(0.5, 0.5, width - 1, height - 1);
            ctx.stroke();
        }
    }

    MouseArea {
        anchors.fill: parent
        enabled: page.step <= page.lastStep
        onClicked: page.step++
    }

    Rectangle {
        visible: page.step <= page.lastStep
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: parent.bottom
        anchors.bottomMargin: Units.gu(3)
        width: hint.implicitWidth + Units.gu(3)
        height: hint.implicitHeight + Units.gu(1.4)
        radius: height / 2
        color: "#99000000"
        Label {
            id: hint
            anchors.centerIn: parent
            text: (page.step + 1) + "/8  " + page.names[Math.min(page.step, page.lastStep)] + "  - tap for next"
            color: "#ffffff"
            font.pixelSize: FontUtils.sizeToPixels("small")
        }
    }

    // after the last pattern: look at what you saw
    footer: VerdictBar {
        visible: page.step > page.lastStep
        height: visible ? implicitHeight : 0
        note: "Even colours, no dead or stuck pixels, no tint, no banding?"
        onVerdict: function(status) { page.app.finish(page.test.id, status) }
    }
    Button {
        visible: page.step > page.lastStep
        anchors.centerIn: parent
        width: Units.gu(24)
        text: "Look again"
        LuneOSButton.mainColor: LuneOSButton.secondaryColor
        onClicked: page.step = 0
    }
}
