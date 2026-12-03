// Records the accelerometer for a while and prints it as one line: how hard did the phone move?
// qml --apptype core accel-trace.qml        (QT_QPA_PLATFORM=offscreen)
// Used by the haptics test: start it, trigger a buzz, compare the shaking in the buzz window with the rest.
import QtQuick
import QtSensors

QtObject {
    id: root
    property var samples: []
    property double t0: Date.now()
    property int seconds: 6
    property Accelerometer acc: Accelerometer {
        active: true
        dataRate: 400
        onReadingChanged: root.samples.push([Date.now() - root.t0, reading.x, reading.y, reading.z])
    }
    property Timer stop: Timer {
        interval: root.seconds * 1000
        running: true
        onTriggered: { console.log("TRACE " + JSON.stringify(root.samples)); Qt.quit(); }
    }
}
