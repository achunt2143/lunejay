#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Cross-build a modified copy of a recipe's source tree with the recipe's own environment, without
# running bitbake: bitbake leaves temp/run.do_configure and temp/run.do_compile in every work directory,
# complete with the toolchain environment and the exact cmake/meson/make command line. This re-runs
# them with the source and build directories swapped for yours. The work directory (sysroots,
# toolchain.cmake) is only read.
#
#   oe-build.sh RECIPE SRCDIR BUILDDIR [configure|compile|both]
#
#   oe-build.sh qtsensors-sensorfw-plugin ~/scratch/plugin-src ~/scratch/plugin-build
#
# The recipe must have been built once on this machine (that is what leaves the run scripts).
# OE_WORKROOT overrides the work root (default: the halium-arm64 one on the build disk).
set -euo pipefail

WORKROOT=${OE_WORKROOT:-/run/media/andrew/StuffLinux/luneos/tmp/work/halium_arm64-webos-linux}
recipe=${1:?recipe}; src=$(readlink -f "${2:?source dir}"); bld=$(readlink -m "${3:?build dir}"); mode=${4:-both}

W=$(ls -d "$WORKROOT/$recipe"/*/ 2>/dev/null | sed -n 1p); W=${W%/}
[ -n "$W" ] || { echo "no work dir for $recipe under $WORKROOT (build it once)" >&2; exit 1; }
S0=$(ls -d "$W"/sources/*/ 2>/dev/null | sed -n 1p); S0=${S0%/}
B0=$W/build
mkdir -p "$bld"

derive() { # <task> -> a script that works on $src and $bld
    local run
    run=$(ls -t "$W"/temp/run."$1".* 2>/dev/null | sed -n 1p)
    [ -n "$run" ] || { echo "no $W/temp/run.$1.* (was $recipe ever built here?)" >&2; return 1; }
    sed -e "s#$S0#$src#g" -e "s#$B0#$bld#g" -e "s#$W/cmake.status#$bld/cmake.status#g" "$run" > "$bld/run.$1.sh"
}

if [ "$mode" = configure ] || [ "$mode" = both ]; then
    derive do_configure
    sh "$bld/run.do_configure.sh" > "$bld/configure.log" 2>&1 || { tail -30 "$bld/configure.log" >&2; exit 1; }
    echo "configured ($bld/configure.log)"
fi
if [ "$mode" = compile ] || [ "$mode" = both ]; then
    derive do_compile
    sh "$bld/run.do_compile.sh" > "$bld/compile.log" 2>&1 || { tail -40 "$bld/compile.log" >&2; exit 1; }
    echo "compiled ($bld/compile.log)"
fi
