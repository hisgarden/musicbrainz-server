#!/usr/bin/env bash

set -e

MBS_HOME=/home/musicbrainz
MBS_ROOT=$MBS_HOME/musicbrainz-server

cd "$MBS_ROOT"

if [ ! -f root/static/build/server.js ]
then
    if command -v bun > /dev/null 2>&1; then
        sudo -E -H -u musicbrainz bun bun-build.mjs server
    else
        sudo -E -H -u musicbrainz carton exec -- ./script/compile_resources.sh server
    fi
fi

export HOME="$MBS_HOME"
exec chpst -u musicbrainz:musicbrainz \
    carton exec -- ./script/start_renderer.pl
