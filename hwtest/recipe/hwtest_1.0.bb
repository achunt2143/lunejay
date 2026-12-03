SUMMARY = "Hardware test suite for LuneOS devices: the luneos-hwtest command, its Luna service and the Hardware Test app"
DESCRIPTION = "A catalog of automatic and interactive hardware checks (display, touch, keys, haptics, audio, sensors, \
radios, power, security, fingerprint, ...) run from a shell, over the Luna bus, or from a Samsung-style test app."
SECTION = "webos/apps"
LICENSE = "GPL-3.0-only"
LIC_FILES_CHKSUM = "file://${COMMON_LICENSE_DIR}/GPL-3.0-only;md5=c79ff39f19dfec6d293b95dea7b07891"
PV = "1.0.0"

# Development layout: the project tree is copied to files/hwtest next to this recipe.
# For upstream, move it to its own webOS-ports repository and use
#   inherit webos_ports_repo
#   SRC_URI = "${WEBOS_PORTS_GIT_REPO_COMPLETE}"
#   SRCREV = "..."
SRC_URI = "file://hwtest"
S = "${UNPACKDIR}/hwtest"

inherit allarch webos_filesystem_paths

SVC = "org.webosports.service.hwtest"
APP = "org.webosports.app.hwtest"

do_compile[noexec] = "1"

do_install() {
    # the service: JS, run by run-js-service; its engine and catalog are shared with the command
    install -d ${D}${webos_servicesdir}/${SVC}
    cp -R ${S}/package.json ${S}/service.js ${S}/engine ${S}/catalog ${S}/probes ${S}/tools ${D}${webos_servicesdir}/${SVC}/
    chmod 0755 ${D}${webos_servicesdir}/${SVC}/engine/cli.js ${D}${webos_servicesdir}/${SVC}/tools/ff_vibrate.py

    # the app: QML
    install -d ${D}${webos_applicationsdir}/${APP}
    cp -R ${S}/app/${APP}/. ${D}${webos_applicationsdir}/${APP}/

    # luna-service2 registration
    for d in services.d roles.d api-permissions.d groups.d client-permissions.d manifests.d; do
        install -d ${D}${datadir}/luna-service2/$d
        install -m 0644 ${S}/ls2/$d/* ${D}${datadir}/luna-service2/$d/
    done

    install -d ${D}${bindir}
    install -m 0755 ${S}/bin/luneos-hwtest ${D}${bindir}/luneos-hwtest

    # results and reports
    install -d ${D}${localstatedir}/lib/hwtest
}

FILES:${PN} += " \
    ${webos_servicesdir}/${SVC} \
    ${webos_applicationsdir}/${APP} \
    ${datadir}/luna-service2 \
    ${localstatedir}/lib/hwtest \
"

RDEPENDS:${PN} = "nodejs luna-next-cardshell"
# the tests call these; a missing one fails its own test, not the suite
RRECOMMENDS:${PN} = " \
    pulseaudio-misc iw bluez5 jq python3-core qtdeclarative-tools qtsensors \
    org.webosports.service.torch org.webosports.app.messwerk \
"
