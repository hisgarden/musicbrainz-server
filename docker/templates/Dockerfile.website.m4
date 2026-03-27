m4_include(`macros.m4')m4_dnl
# =============================================================================
# Stage 1: BUILD — install all deps, compile resources, strip build deps
# =============================================================================
FROM phusion/baseimage:jammy-1.0.1 AS build

ARG DEBIAN_FRONTEND=noninteractive

run_with_apt_cache \
    keep_apt_cache && \
    apt_install(`rsync sudo curl wget unzip iputils-ping lsof') && \
    apt-get upgrade -y -o Dpkg::Options::="--force-confold"

setup_mbs_root()

install_perl_and_mbs_run_deps()

copy_mb(`cpanfile cpanfile.snapshot ./')

install_perl_modules(` --deployment')

RUN chown_mb(`/home/musicbrainz/data-dumps')

copy_common_mbs_files

git_info

install_translations()

install_javascript_and_templates

# =============================================================================
# Stage 2: RUNTIME — clean image with no build-tool layers
# =============================================================================
FROM phusion/baseimage:jammy-1.0.1

ARG DEBIAN_FRONTEND=noninteractive

run_with_apt_cache \
    keep_apt_cache && \
    apt_install(`rsync sudo curl wget unzip iputils-ping lsof') && \
    apt-get upgrade -y -o Dpkg::Options::="--force-confold"

setup_mbs_root()

install_perl_and_mbs_run_deps()

# Copy Perl carton modules from build
COPY --from=build --chown=musicbrainz:musicbrainz \
    /home/musicbrainz/carton-local/ /home/musicbrainz/carton-local/

# Copy entire MBS application from build
COPY --from=build --chown=musicbrainz:musicbrainz \
    MBS_ROOT/ MBS_ROOT/

RUN chown_mb(`/home/musicbrainz/data-dumps')
RUN chown_mb(`/tmp/ttc')

git_info

COPY --chmod=0755 \
    docker/musicbrainz-website/template-renderer.service \
    /etc/service/template-renderer/run
COPY --chmod=0755 \
    docker/musicbrainz-website/website.service \
    /etc/service/website/run
RUN touch \
        /etc/service/template-renderer/down \
        /etc/service/website/down

COPY --chmod=0755 \
    docker/scripts/start_musicbrainz_server.sh \
    docker/scripts/start_template_renderer.sh \
    docker/musicbrainz-website/dbdefs_to_js.sh \
    /usr/local/bin/

HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 \
    CMD curl -sf http://localhost:5000/ws/2/artist/65f4f0c5-ef9e-490c-aee3-909e7ae6b2ab?fmt=json || exit 1
