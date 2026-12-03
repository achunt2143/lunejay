# hwtest: hardware test suite for LuneOS devices

A test menu in the LuneOS look (QML, LuneOS.Forms) and a command line, one catalog of tests.

```
hwtest/
  catalog/tests.js     the tests, as data (117 on bluejay): shell, luna or probe + an expectation
  engine/hwtest.js     runs them, plus the device actions (vibrate, tone, mic, torch, ...)
  engine/cli.js        luneos-hwtest: list | run | report | action | open | doc
  service.js           Luna service org.webosports.service.hwtest (JS, run-js-service)
  app/org.webosports.app.hwtest/   the QML app (tiles, interactive pages)
  ls2/                 luna-service2 registration (roles, permissions, manifests)
  probes/ tools/       helpers the tests call (QtSensors probe, force-feedback vibrator)
  recipe/hwtest_1.0.bb Yocto recipe (not built yet)
  install.sh           push everything to a device over adb
  COOKBOOK.md          how to test each piece, status of the build, findings
```

```
./install.sh            # adb push; a first install needs one reboot so the app manager sees the app
adb shell luneos-hwtest run all          # every automatic test, exit 1 if any failed
adb shell luneos-hwtest run cellular     # one group;  run haptics.evdev  one test
adb shell luneos-hwtest run all --risky  # also: screen off/on, buzz, tone, suspend (adb drops for a moment)
adb shell luneos-hwtest report           # last result of every test
adb shell luneos-hwtest open test:touch.edges     # the app, straight onto a page
./tools/gen-cookbook.sh                  # refresh the tables of COOKBOOK.md from the catalog
```

A failing test with a `known` note is a diagnosed defect of the port, not a regression: the note says why.

## Building the package (validated with bitbake, 2026-11-23)

`recipe/hwtest_1.0.bb` builds an `allarch` ipk (`hwtest_1.0.0-r0_all.ipk`: the command, the Luna service, the QML app and the
luna-service2 registration). The project tree travels as local files, so for now copy it next to the recipe in a layer; moving it to
its own webOS-ports repository (`inherit webos_ports_repo`, see the comment in the recipe) is the upstream shape. It is not a layer patch
because the tree holds a binary icon.

```
L=~/luneos-build/webos-ports/meta-webos-ports/meta-luneos/recipes-support/hwtest
mkdir -p $L/hwtest/hwtest && cp recipe/hwtest_1.0.bb $L/
cp -R package.json service.js engine catalog probes tools app ls2 bin $L/hwtest/hwtest/
~/luneos-build/build-bluejay-wrynose.sh hwtest        # the fenced wrapper; then add `hwtest` to a packagegroup or image
```
Runtime tools the tests call are `RRECOMMENDS` (`pulseaudio-misc` for paplay/parec, `iw`, `bluez5`, `jq`, `python3-core`,
`qtdeclarative-tools`, `qtsensors`, the torch service and Messwerk): a missing one fails its own test, not the suite.

