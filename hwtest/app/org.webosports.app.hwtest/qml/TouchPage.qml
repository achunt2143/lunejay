import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import LunaNext.Common 0.1
import LuneOS.Forms 1.0

/*
 * Three touch tests on one page. mode:
 *   draw   drag over the whole screen; the line must be unbroken, no dead zone
 *   multi  put down five fingers; every one must be followed
 *   edges  touch every cell of the grid, corners and borders too
 */
AppPage {
    id: page
    property var test
    property string mode: "draw"
    readonly property var app: Window.window
    property int active: 0
    property int maxActive: 0
    property int cellsHit: 0
    property var hit: ({})
    property var last: ({})
    property var pending: []
    readonly property int cols: 6
    readonly property int rows: 12
    readonly property var colors: ["#d62828", "#2a9d3f", "#2a62d6", "#c98a00", "#a329c9", "#00a0a8", "#e86a10", "#555555", "#000000", "#6a3fd1"]

    title: test.title
    padding: 0

    function done() {
        if (mode === "multi") return maxActive >= 5;
        if (mode === "edges") return cellsHit >= cols * rows;
        return true;
    }

    function handle(points) {
        var n = 0;
        for (var i = 0; i < touch.touchPoints.length; i++) if (touch.touchPoints[i].pressed) n++;
        active = n;
        if (n > maxActive) maxActive = n;

        for (var j = 0; j < points.length; j++) {
            var p = points[j];
            if (mode === "draw") {
                var prev = last[p.pointId];
                if (p.pressed) {
                    if (prev) pending.push([prev.x, prev.y, p.x, p.y, colors[p.pointId % 10]]);
                    else pending.push([p.x, p.y, p.x, p.y, colors[p.pointId % 10]]);
                    last[p.pointId] = {x: p.x, y: p.y};
                } else {
                    delete last[p.pointId];
                }
            } else if (mode === "edges" && p.pressed) {
                var c = Math.max(0, Math.min(cols - 1, Math.floor(p.x / (area.width / cols))));
                var r = Math.max(0, Math.min(rows - 1, Math.floor(p.y / (area.height / rows))));
                var key = c + "," + r;
                if (!hit[key]) {
                    hit[key] = true;
                    cellsHit++;
                    hit = Object.assign({}, hit);
                }
            }
        }
        if (mode === "draw") canvas.requestPaint();
    }

    footer: VerdictBar {
        canPass: page.done()
        note: page.done() ? "" : (page.mode === "multi" ? "needs 5 fingers at once" : (page.mode === "edges" ? "touch every cell first" : ""))
        onVerdict: function(status) { page.app.finish(page.test.id, status) }
    }

    Item {
        id: area
        anchors.fill: parent
        clip: true

        // draw: a canvas that keeps what was drawn
        Canvas {
            id: canvas
            anchors.fill: parent
            visible: page.mode === "draw"
            onPaint: {
                var ctx = getContext("2d");
                ctx.lineCap = "round";
                ctx.lineWidth = Units.gu(1.1);
                var segs = page.pending;
                page.pending = [];
                for (var i = 0; i < segs.length; i++) {
                    ctx.strokeStyle = segs[i][4];
                    ctx.beginPath();
                    ctx.moveTo(segs[i][0], segs[i][1]);
                    ctx.lineTo(segs[i][2] + 0.01, segs[i][3]);
                    ctx.stroke();
                }
            }
        }

        // edges: the grid
        Grid {
            visible: page.mode === "edges"
            anchors.fill: parent
            columns: page.cols
            Repeater {
                model: page.cols * page.rows
                Rectangle {
                    width: area.width / page.cols
                    height: area.height / page.rows
                    color: page.hit[(index % page.cols) + "," + Math.floor(index / page.cols)] ? "#7fd18f" : "transparent"
                    border.color: Colors.ruleDark
                    border.width: 1
                }
            }
        }

        // multi: a ring and a number under each finger
        Repeater {
            model: 10
            Rectangle {
                readonly property var tp: touch.touchPoints[index]
                visible: page.mode !== "edges" && tp.pressed
                x: tp.x - width / 2
                y: tp.y - height / 2
                width: Units.gu(9)
                height: width
                radius: width / 2
                color: "transparent"
                border.color: page.colors[index % 10]
                border.width: 4
                Label {
                    anchors.centerIn: parent
                    text: index + 1
                    color: page.colors[index % 10]
                    font.pixelSize: FontUtils.sizeToPixels("large")
                    font.bold: true
                }
            }
        }

        MultiPointTouchArea {
            id: touch
            anchors.fill: parent
            maximumTouchPoints: 10
            mouseEnabled: true
            touchPoints: [
                TouchPoint {}, TouchPoint {}, TouchPoint {}, TouchPoint {}, TouchPoint {},
                TouchPoint {}, TouchPoint {}, TouchPoint {}, TouchPoint {}, TouchPoint {}
            ]
            onTouchUpdated: function(points) { page.handle(points) }
        }

        // status line
        Rectangle {
            anchors.left: parent.left
            anchors.top: parent.top
            anchors.margins: Units.gu(1)
            width: statusText.implicitWidth + Units.gu(2)
            height: statusText.implicitHeight + Units.gu(1)
            radius: Units.gu(0.6)
            color: "#cceeeeee"
            Label {
                id: statusText
                anchors.centerIn: parent
                color: Colors.text
                font.pixelSize: FontUtils.sizeToPixels("small")
                text: page.mode === "draw" ? "drag over the whole screen"
                      : page.mode === "multi" ? "now " + page.active + ", most " + page.maxActive + " of 5"
                      : page.cellsHit + " of " + (page.cols * page.rows) + " cells"
            }
        }
        Button {
            visible: page.mode === "draw"
            anchors.right: parent.right
            anchors.top: parent.top
            anchors.margins: Units.gu(1)
            text: "Clear"
            LuneOSButton.mainColor: LuneOSButton.secondaryColor
            onClicked: { var c = canvas.getContext("2d"); c.clearRect(0, 0, canvas.width, canvas.height); canvas.requestPaint(); }
        }
    }
}
