// Headless sensor probe: qml --apptype core /tmp/sensors.qml
// Starts every QtSensors type, waits, prints one JSON line per sensor.
import QtQuick
import QtSensors

QtObject {
    id: root
    property var seen: ({})
    function note(name, s, vals) { seen[name] = { backend: s.connectedToBackend, active: s.active, vals: vals } }
    property list<Sensor> sensors: [
        Accelerometer { id: acc; active: true; dataRate: 20; onReadingChanged: root.note("accelerometer", acc, [reading.x, reading.y, reading.z]) },
        Gyroscope { id: gyr; active: true; dataRate: 20; onReadingChanged: root.note("gyroscope", gyr, [reading.x, reading.y, reading.z]) },
        Magnetometer { id: mag; active: true; dataRate: 20; onReadingChanged: root.note("magnetometer", mag, [reading.x, reading.y, reading.z, reading.calibrationLevel]) },
        ProximitySensor { id: prox; active: true; onReadingChanged: root.note("proximity", prox, [reading.near]) },
        LightSensor { id: light; active: true; onReadingChanged: root.note("light", light, [reading.illuminance]) },
        PressureSensor { id: press; active: true; onReadingChanged: root.note("pressure", press, [reading.pressure, reading.temperature]) },
        OrientationSensor { id: ori; active: true; onReadingChanged: root.note("orientation", ori, [reading.orientation]) },
        RotationSensor { id: rot; active: true; onReadingChanged: root.note("rotation", rot, [reading.x, reading.y, reading.z]) },
        AmbientTemperatureSensor { id: temp; active: true; onReadingChanged: root.note("ambient_temperature", temp, [reading.temperature]) },
        HumiditySensor { id: hum; active: true; onReadingChanged: root.note("humidity", hum, [reading.relativeHumidity]) }
    ]
    property Timer t: Timer {
        interval: 3500; running: true
        onTriggered: {
            var names = ["accelerometer","gyroscope","magnetometer","proximity","light","pressure","orientation","rotation","ambient_temperature","humidity"];
            var objs = [acc, gyr, mag, prox, light, press, ori, rot, temp, hum];
            for (var i = 0; i < names.length; ++i) {
                var s = root.seen[names[i]];
                console.log("SENSOR " + names[i] + " backend=" + objs[i].connectedToBackend + " active=" + objs[i].active + " reading=" + (s ? JSON.stringify(s.vals) : "none"));
            }
            Qt.quit()
        }
    }
}
