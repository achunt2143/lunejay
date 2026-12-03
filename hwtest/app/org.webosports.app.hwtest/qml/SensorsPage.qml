import QtQuick
import QtQuick.Controls
import QtQuick.Controls.LuneOS 2.0
import QtSensors
import LunaNext.Common 0.1
import LuneOS.Forms 1.0
import "Status.js" as Status

/* The sensors, live, through QtSensors (sensorfwd). Tilt, turn and shake the phone. */
AppPage {
    id: page
    property var test
    readonly property var app: Window.window

    title: "Live sensors"
    explanation: "Tilt, turn and shake the phone; cover the top of the screen for proximity and light. Turn it in figure-8s and watch the field: a healthy magnetometer keeps |B| at 25-65 uT whatever the orientation."

    function f(v, d) { return (v === undefined || v === null) ? "-" : Number(v).toFixed(d === undefined ? 2 : d); }

    Accelerometer { id: acc; active: true; dataRate: 25 }
    Gyroscope { id: gyr; active: true; dataRate: 25 }
    Magnetometer {
        id: mag; active: true; dataRate: 25
        // The field strength over time: a calibrated sensor turned through every orientation keeps |B| near the
        // earth's 25-65 uT, one with an offset (or a magnet beside it) swings by about twice the earth field.
        onReadingChanged: {
            var b = Math.sqrt(reading.x * reading.x + reading.y * reading.y + reading.z * reading.z) * 1e6;
            page.magNow = b;
            if (b < page.magMin) page.magMin = b;
            if (b > page.magMax) page.magMax = b;
        }
    }
    ProximitySensor { id: prox; active: true }
    LightSensor { id: light; active: true }
    OrientationSensor { id: ori; active: true }
    PressureSensor { id: press; active: true }

    property real magNow: 0
    property real magMin: 1e9
    property real magMax: 0
    readonly property var orientations: ["unknown", "top up", "top down", "left up", "right up", "face up", "face down"]

    footer: VerdictBar {
        onVerdict: function(status) { page.app.finish(page.test.id, status) }
    }

    SettingsPageContent {
        FormGroup {
            title: "Motion"
            StatRow {
                label: "Accelerometer (m/s2)"
                value: acc.reading ? page.f(acc.reading.x, 1) + "  " + page.f(acc.reading.y, 1) + "  " + page.f(acc.reading.z, 1) : "-"
                valueColor: acc.connectedToBackend ? Colors.text : Status.fail
            }
            StatRow {
                label: "Gyroscope (rad/s)"
                value: gyr.reading ? page.f(gyr.reading.x) + "  " + page.f(gyr.reading.y) + "  " + page.f(gyr.reading.z) : "-"
                valueColor: gyr.connectedToBackend ? Colors.text : Status.fail
            }
            StatRow {
                label: "Magnetometer (uT)"
                value: mag.reading ? page.f(mag.reading.x * 1e6, 0) + "  " + page.f(mag.reading.y * 1e6, 0) + "  " + page.f(mag.reading.z * 1e6, 0) : "-"
                valueColor: mag.connectedToBackend ? Colors.text : Status.fail
            }
            StatRow {
                label: "Field |B| now (uT)"
                value: mag.reading ? page.f(page.magNow, 0) : "-"
                valueColor: mag.reading && page.magNow >= 15 && page.magNow <= 120 ? Colors.text : Status.warn
            }
            StatRow {
                label: "Field |B| range since opened"
                value: page.magMax > 0 ? page.f(page.magMin, 0) + " .. " + page.f(page.magMax, 0) : "-"
            }
            StatRow {
                label: "Orientation"
                value: ori.reading ? (page.orientations[ori.reading.orientation] || ("" + ori.reading.orientation)) : "-"
                valueColor: ori.connectedToBackend ? Colors.text : Status.fail
            }
        }
        FormGroup {
            title: "Environment"
            StatRow {
                label: "Proximity"
                value: prox.connectedToBackend ? (prox.reading ? (prox.reading.near ? "NEAR" : "far") : "-") : "no backend"
                valueColor: prox.connectedToBackend ? Colors.text : Status.fail
            }
            StatRow {
                label: "Ambient light"
                value: light.connectedToBackend ? (light.reading ? page.f(light.reading.illuminance, 0) + " lx" : "-") : "no backend"
                valueColor: light.connectedToBackend ? Colors.text : Status.fail
            }
            StatRow {
                label: "Barometer"
                value: press.connectedToBackend ? (press.reading ? page.f(press.reading.pressure / 100, 1) + " hPa" : "-") : "no backend"
                valueColor: press.connectedToBackend ? Colors.text : Status.fail
            }
        }
    }
}
