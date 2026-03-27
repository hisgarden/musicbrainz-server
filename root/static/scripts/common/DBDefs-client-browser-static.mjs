/*
 * Static browser shim for DBDefs-client.mjs.
 *
 * Used during Bun builds when dbdefs_to_js.pl hasn't been run.
 * Reads all values from window.__MB__.DBDefs at runtime,
 * with safe fallbacks for build-time bundling.
 */

const GLOBAL_NS = '__MB__';
const DBDefs = (typeof window !== 'undefined' && window[GLOBAL_NS])
  ? window[GLOBAL_NS].DBDefs || {}
  : {};

export const CRITIQUEBRAINZ_SERVER = DBDefs.CRITIQUEBRAINZ_SERVER ?? '';
export const DB_STAGING_TESTING_FEATURES = DBDefs.DB_STAGING_TESTING_FEATURES ?? false;
export const DEVELOPMENT_SERVER = DBDefs.DEVELOPMENT_SERVER ?? false;
export const DISABLE_IMAGE_EDITING = DBDefs.DISABLE_IMAGE_EDITING ?? false;
export const GIT_BRANCH = DBDefs.GIT_BRANCH ?? '';
export const GIT_SHA = DBDefs.GIT_SHA ?? '';
export const MAPBOX_ACCESS_TOKEN = DBDefs.MAPBOX_ACCESS_TOKEN ?? '';
export const MAPBOX_MAP_ID = DBDefs.MAPBOX_MAP_ID ?? '';
export const MB_LANGUAGES = DBDefs.MB_LANGUAGES ?? {};
export const MTCAPTCHA_PUBLIC_KEY = DBDefs.MTCAPTCHA_PUBLIC_KEY ?? '';
export const MTCAPTCHA_PRIVATE_TEST_KEY = DBDefs.MTCAPTCHA_PRIVATE_TEST_KEY ?? '';
export const SENTRY_DSN_PUBLIC = DBDefs.SENTRY_DSN_PUBLIC ?? '';
export const STATIC_RESOURCES_LOCATION = DBDefs.STATIC_RESOURCES_LOCATION ?? '';
export const WEB_SERVER = DBDefs.WEB_SERVER ?? '';
export const WIKITRANS_SERVER = DBDefs.WIKITRANS_SERVER ?? '';

// Re-export all as default for `import * as DBDefs` patterns
export default DBDefs;
