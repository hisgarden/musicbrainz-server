#!/usr/bin/env bash

# Run Perl tests with Devel::Cover to generate code coverage report.
# This is optional and significantly slower than regular test runs.
#
# Usage: ./docker/musicbrainz-tests/run_perl_coverage.sh
# Output: cover_db/ directory + HTML report

set -e -o pipefail -x

cd "$MBS_ROOT"

. docker/musicbrainz-tests/sv_start_if_down.sh

# Install Devel::Cover if not already present
perl -MDevel::Cover -e1 2>/dev/null || {
    echo "Installing Devel::Cover..."
    sudo cpanm --notest Devel::Cover
}

sv_start_if_down postgresql redis

# Clean previous coverage data
rm -rf cover_db

# Run Perl tests with coverage instrumentation
# Uses a subset of tests (skip pgTAP — not Perl code)
HARNESS_PERL_SWITCHES="-MDevel::Cover=-db,cover_db,-ignore,^t/,-ignore,/carton-local/" \
    sudo -E -H -u musicbrainz carton exec -- prove \
    --source Perl \
    -I lib \
    t/tests.t \
    -v || true

# Generate HTML report
sudo -E -H -u musicbrainz cover -report html -outputdir cover_html cover_db

echo "Coverage report generated in cover_html/"

if [ "$GITHUB_ACTIONS" = 'true' ]; then
    if [ -d cover_html ]; then
        cp -Ra cover_html "$GITHUB_WORKSPACE"/cover_html
    fi
fi
