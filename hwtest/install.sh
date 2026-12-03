#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Put the hardware test suite on a LuneOS device over adb (development install;
# the image gets it from the hwtest recipe).
#
#   ./install.sh            copy everything, then ask the system to notice it
#   ./install.sh --run      ... and run the automatic tests when done
#
# Needs: adb with an authorized device, root in `adb shell`.

set -e
here=$(cd "$(dirname "$0")" && pwd)
SVC=org.webosports.service.hwtest
APP=org.webosports.app.hwtest
SVC_DIR=/usr/palm/services/$SVC
APP_DIR=/usr/palm/applications/$APP
LS2=/usr/share/luna-service2

adb get-state >/dev/null

# An old instance would keep answering with the old code, or hang once its files are gone:
# stop the service and the app first (the hub starts the service again on the next call).
adb shell "for p in \$(ps -A -o pid,args | grep -E 'org.webosports.service.hwtest|qml-runner.*org.webosports.app.hwtest' | grep -v grep | awk '{print \$1}'); do kill \$p; done; sleep 1; true"

echo "service -> $SVC_DIR"
adb shell "rm -rf $SVC_DIR && mkdir -p $SVC_DIR"
for f in package.json service.js engine catalog probes tools; do
    adb push "$here/$f" "$SVC_DIR/" >/dev/null
done

echo "app -> $APP_DIR"
adb shell "rm -rf $APP_DIR && mkdir -p $APP_DIR"
adb push "$here/app/$APP/." "$APP_DIR/" >/dev/null

echo "luna-service2 registration"
for d in services.d roles.d api-permissions.d groups.d client-permissions.d manifests.d; do
    adb push "$here/ls2/$d/." "$LS2/$d/" >/dev/null
done

echo "luneos-hwtest command"
adb push "$here/bin/luneos-hwtest" /usr/bin/luneos-hwtest >/dev/null

adb shell "chown -R root:root $SVC_DIR $APP_DIR; chmod -R go-w $SVC_DIR $APP_DIR; chmod 755 /usr/bin/luneos-hwtest $SVC_DIR/engine/cli.js; mkdir -p /var/lib/hwtest"

# Ask the hub and the application manager to look again. A device that has never
# seen these manifests may still need a reboot before the app may call the service.
adb shell "ls-control scan-services >/dev/null 2>&1 || true"
adb shell "luna-send -n 1 luna://com.webos.service.applicationmanager/rescan '{}' >/dev/null 2>&1 || true"

echo "installed. Try:  adb shell luneos-hwtest run all"
if [ "$1" = "--run" ]; then
    adb shell luneos-hwtest run all
fi
