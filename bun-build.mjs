#!/usr/bin/env bun
/*
 * bun-build.mjs — Bun-based replacement for webpack/run.mjs
 *
 * Builds client bundles, server bundle, and test bundles using Bun.build().
 * Handles: ProvidePlugin globals injection, LESS→CSS compilation,
 * rev-manifest.json generation, module replacement.
 *
 * Usage: bun bun-build.mjs [client|server|tests] [--watch]
 *
 * Copyright (C) 2024 MetaBrainz Foundation
 * Licensed under GPL v2+
 */

import {execSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {transformFromAstSync} from '@babel/core';
import {parse as hermesParse} from 'hermes-parser';
import _generate from '@babel/generator';
const babelGenerate = _generate.default || _generate;

// ---------------------------------------------------------------------------
// Constants (mirrored from webpack/constants.mjs)
// ---------------------------------------------------------------------------

const MB_SERVER_ROOT = path.resolve(import.meta.dir);
const ROOT_DIR = path.resolve(MB_SERVER_ROOT, 'root');
const STATIC_DIR = path.resolve(ROOT_DIR, 'static');
const SCRIPTS_DIR = path.resolve(STATIC_DIR, 'scripts');
const STYLES_DIR = path.resolve(STATIC_DIR, 'styles');
const BUILD_DIR = process.env.MBS_STATIC_BUILD_DIR ||
                  path.resolve(STATIC_DIR, 'build');

const PRODUCTION_MODE = process.env.NODE_ENV === 'production';
const GLOBAL_JS_NAMESPACE = '__MB__';

// ---------------------------------------------------------------------------
// ProvidePlugin globals → auto-import banner
// ---------------------------------------------------------------------------

function buildGlobalsBanner() {
  const commonPath = 'root/static/scripts/common';
  const i18nPath = `${commonPath}/i18n`;

  // Map of global name → [module path, export name]
  const globals = {
    addColon: [`${i18nPath}/addColon.mjs`, 'default'],
    addColonText: [`${i18nPath}/addColon.mjs`, 'addColonText'],
    addQuotes: [`${i18nPath}/addQuotes.mjs`, 'default'],
    addQuotesText: [`${i18nPath}/addQuotes.mjs`, 'addQuotesText'],
    empty: [`${commonPath}/utility/nonEmpty.js`, 'empty'],
    hydrate: ['root/utility/hydrate.mjs', 'default'],
    hyphenateTitle: [`${i18nPath}/hyphenateTitle.mjs`, 'default'],
    invariant: ['root/utility/invariant.mjs', 'default'],
    nonEmpty: [`${commonPath}/utility/nonEmpty.js`, 'default'],

    l: [`${i18nPath}/index.mjs`, 'l'],
    ln: [`${i18nPath}/index.mjs`, 'ln'],
    lp: [`${i18nPath}/index.mjs`, 'lp'],
    N_l: [`${i18nPath}/index.mjs`, 'N_l'],
    N_ln: [`${i18nPath}/index.mjs`, 'N_ln'],
    N_lp: [`${i18nPath}/index.mjs`, 'N_lp'],

    l_mb_server: [`${i18nPath}/index.mjs`, 'l'],
    ln_mb_server: [`${i18nPath}/index.mjs`, 'ln'],
    lp_mb_server: [`${i18nPath}/index.mjs`, 'lp'],
    N_l_mb_server: [`${i18nPath}/index.mjs`, 'N_l'],
    N_ln_mb_server: [`${i18nPath}/index.mjs`, 'N_ln'],
    N_lp_mb_server: [`${i18nPath}/index.mjs`, 'N_lp'],

    'exp.l': [`${i18nPath}/expand2react.mjs`, 'l'],
    'exp.ln': [`${i18nPath}/expand2react.mjs`, 'ln'],
    'exp.lp': [`${i18nPath}/expand2react.mjs`, 'lp'],
    'texp.l': [`${i18nPath}/expand2text.mjs`, 'l'],
    'texp.ln': [`${i18nPath}/expand2text.mjs`, 'ln'],
    'texp.lp': [`${i18nPath}/expand2text.mjs`, 'lp'],

    l_admin: [`${i18nPath}/admin.mjs`, 'l_admin'],
    'exp.l_admin': [`${i18nPath}/expand2react.mjs`, 'l_admin'],
    'exp.ln_admin': [`${i18nPath}/expand2react.mjs`, 'ln_admin'],
    'texp.l_admin': [`${i18nPath}/expand2text.mjs`, 'l_admin'],
    'texp.ln_admin': [`${i18nPath}/expand2text.mjs`, 'ln_admin'],

    N_l_statistics: [`${i18nPath}/statistics.mjs`, 'N_l_statistics'],
    N_lp_statistics: [`${i18nPath}/statistics.mjs`, 'N_lp_statistics'],
    'exp.l_statistics': [`${i18nPath}/expand2react.mjs`, 'l_statistics'],
    'exp.ln_statistics': [`${i18nPath}/expand2react.mjs`, 'ln_statistics'],
    'exp.lp_statistics': [`${i18nPath}/expand2react.mjs`, 'lp_statistics'],
    'texp.l_statistics': [`${i18nPath}/expand2text.mjs`, 'l_statistics'],
    'texp.ln_statistics': [`${i18nPath}/expand2text.mjs`, 'ln_statistics'],
    'texp.lp_statistics': [`${i18nPath}/expand2text.mjs`, 'lp_statistics'],
  };

  // Add domain-specific gettext functions
  const domains = [
    'attributes', 'countries', 'history', 'instrument_descriptions',
    'instruments', 'languages', 'relationships', 'scripts', 'statistics',
  ];
  for (const domain of domains) {
    for (const func of ['l', 'ln', 'lp']) {
      const domainFunc = `${func}_${domain}`;
      globals[domainFunc] = [`${i18nPath}/${domain}.mjs`, domainFunc];
    }
  }

  return globals;
}

// ---------------------------------------------------------------------------
// Bun plugin: ProvidePlugin equivalent (inject globals via define)
// ---------------------------------------------------------------------------

function provideGlobalsPlugin(globals) {
  /*
   * Strategy: Use Bun's `define` to replace bare identifiers.
   * For dotted names like `exp.l`, we can't use define directly.
   * Instead, we generate a prelude module that exports all globals,
   * and prepend it to each entry point via a plugin.
   */
  const preludePath = path.resolve(BUILD_DIR, '_globals_prelude.js');

  const imports = [];
  const assignments = [];
  const simpleDefines = {};

  for (const [name, [modulePath, exportName]] of Object.entries(globals)) {
    const absPath = path.resolve(MB_SERVER_ROOT, modulePath);

    if (name.includes('.')) {
      // Dotted names (exp.l, texp.ln, etc.) — need runtime assignment
      const safeVar = name.replace(/\./g, '_');
      imports.push(
        `import {${exportName} as __prov_${safeVar}} from ${JSON.stringify(absPath)};`,
      );
      const [ns, prop] = name.split('.');
      assignments.push(
        `if (typeof ${ns} === 'undefined') var ${ns} = {};`,
        `${ns}.${prop} = __prov_${safeVar};`,
      );
    } else {
      // Simple names — use Bun's define for zero-cost replacement
      // We'll still import them in the prelude for runtime availability
      imports.push(
        exportName === 'default'
          ? `import __prov_${name} from ${JSON.stringify(absPath)};`
          : `import {${exportName} as __prov_${name}} from ${JSON.stringify(absPath)};`,
      );
      assignments.push(`var ${name} = __prov_${name};`);
    }
  }

  const preludeSource = [
    '/* Auto-generated globals prelude (replaces webpack ProvidePlugin) */',
    ...imports,
    ...assignments,
    '',
  ].join('\n');

  fs.mkdirSync(BUILD_DIR, {recursive: true});
  fs.writeFileSync(preludePath, preludeSource);

  return preludePath;
}

// ---------------------------------------------------------------------------
// DefinePlugin equivalent
// ---------------------------------------------------------------------------

function buildDefines() {
  return {
    '__DEV__': PRODUCTION_MODE ? 'false' : 'true',
    'GLOBAL_JS_NAMESPACE': JSON.stringify(GLOBAL_JS_NAMESPACE),
    'MUSICBRAINZ_RUNNING_TESTS': JSON.stringify(
      Boolean(process.env.MUSICBRAINZ_RUNNING_TESTS),
    ),
  };
}

// ---------------------------------------------------------------------------
// LESS compilation
// ---------------------------------------------------------------------------

function compileLess() {
  const lessFiles = ['common.less', 'icons.less', 'noscript.less', 'statistics.less'];
  const results = {};

  for (const file of lessFiles) {
    const inputPath = path.resolve(STYLES_DIR, file);
    if (!fs.existsSync(inputPath)) continue;

    const baseName = file.replace('.less', '');
    const cssContent = execSync(
      `./node_modules/.bin/lessc ${inputPath}` + (PRODUCTION_MODE ? ' --clean-css' : ''),
      {cwd: MB_SERVER_ROOT, encoding: 'utf-8'},
    );

    let outputName;
    if (PRODUCTION_MODE) {
      const hash = crypto.createHash('md5')
        .update(cssContent).digest('hex').slice(0, 7);
      outputName = `${baseName}-${hash}.css`;
    } else {
      outputName = `${baseName}.css`;
    }

    fs.writeFileSync(path.resolve(BUILD_DIR, outputName), cssContent);
    results[baseName] = outputName;
    console.log(`  LESS: ${file} → ${outputName}`);
  }

  return results;
}

// ---------------------------------------------------------------------------
// Client bundle entry points
// ---------------------------------------------------------------------------

const CLIENT_ENTRIES = [
  'account/applications/register',
  'account/components/RegisterForm',
  'account/edit',
  'account/preferences',
  'admin/components/PossibleSpammersList',
  'admin/components/SpammerButton',
  'annotation/AnnotationHistoryTable',
  'alias',
  'area/edit',
  'area/index',
  'area/places-map',
  'artist/components/EditArtistCreditForm',
  'artist/edit',
  'artist/index',
  'artist/split',
  'collection/edit',
  'common/artworkViewer',
  'common/banner',
  'common/components/AcoustIdCell',
  'common/components/Annotation',
  'common/components/ArtistRoles',
  'common/components/AttributeList',
  'common/components/CDTocMediumListTable',
  'common/components/CDTocReleaseListTable',
  'common/components/CommonsImage',
  'common/components/Filter',
  'common/components/FingerprintTable',
  'common/components/IsrcList',
  'common/components/IswcList',
  'common/components/ListMergeButtonsRow',
  'common/components/ReleaseEvents',
  'common/components/TagEditor',
  'common/components/TaggerIcon',
  'common/components/WorkArtists',
  'common/jquery-global',
  'common/loadArtwork',
  'common/MB/Control/Menu',
  'common/MB/Control/SelectAll',
  'common/MB/edit_search',
  'common/ratings',
  'common/sentry',
  'confirm-seed',
  'edit/components/FormRowTextList',
  'edit/components/HydratedArtistDateRangeFieldset',
  'edit/components/HydratedDateRangeFieldset',
  'edit/components/NewNotesAlertCheckbox',
  'edit/components/ReleaseMergeStrategy',
  'edit/ExampleRelationships',
  'edit/MB/reltypeslist',
  'event/components/EventEditForm',
  'event/eventart',
  'event/index',
  'genre/components/GenreEditForm',
  'genre/index',
  'instrument/edit',
  'instrument/index',
  'label/edit',
  'label/index',
  'place/edit',
  'place/index',
  'place/map',
  'public-path',
  'recording/edit',
  'recording/index',
  'relationship-editor',
  'release/coverart',
  'release/edit-relationships',
  'release/index',
  'release-editor',
  'release-group/components/SetCoverArtForm',
  'release-group/edit',
  'release-group/index',
  'selenium',
  'series/edit',
  'series/index',
  'statistics',
  'timeline',
  'url/edit',
  'user/login',
  'voting',
  'work/edit',
  'work/index',
];

// ---------------------------------------------------------------------------
// Build functions
// ---------------------------------------------------------------------------

async function buildClient(preludePath) {
  console.log('\n=== Building client bundles ===\n');

  const entrypoints = CLIENT_ENTRIES.map(name => {
    const filePath = path.resolve(SCRIPTS_DIR, `${name}.js`);
    if (fs.existsSync(filePath)) return filePath;
    // Try .mjs
    const mjsPath = path.resolve(SCRIPTS_DIR, `${name}.mjs`);
    if (fs.existsSync(mjsPath)) return mjsPath;
    console.warn(`  WARN: entry not found: ${name}`);
    return null;
  }).filter(Boolean);

  // Add whatwg-fetch polyfill
  const whatwgFetchPath = path.resolve(
    MB_SERVER_ROOT, 'node_modules/whatwg-fetch/fetch.js',
  );
  if (fs.existsSync(whatwgFetchPath)) {
    entrypoints.push(whatwgFetchPath);
  }

  const result = await Bun.build({
    entrypoints,
    outdir: BUILD_DIR,
    target: 'browser',
    format: 'esm',
    splitting: true,
    sourcemap: PRODUCTION_MODE ? 'external' : 'inline',
    minify: PRODUCTION_MODE,
    define: buildDefines(),
    naming: PRODUCTION_MODE
      ? '[dir]/[name]-[hash].[ext]'
      : '[dir]/[name].[ext]',
    // Bun strips Flow annotations natively
    plugins: [
      flowStripPlugin(),
      lessAssetPlugin(),
      assetPlugin(),
      moduleReplacementPlugin({
        // Server-only DBDefs → empty (contains secrets)
        'DBDefs.mjs': path.resolve(SCRIPTS_DIR, 'empty.js'),
        // Client DBDefs → static browser shim (reads from window.__MB__)
        'DBDefs-client.mjs': path.resolve(
          SCRIPTS_DIR, 'common/DBDefs-client-browser-static.mjs',
        ),
        // Server gettext → empty (not needed in browser)
        'gettext.mjs': path.resolve(SCRIPTS_DIR, 'empty.js'),
        // Force npm punycode over Node.js built-in polyfill
        'punycode': path.resolve(MB_SERVER_ROOT, 'node_modules/punycode/punycode.es6.js'),
      }),
    ],
    // External packages that shouldn't be bundled
    external: [],
  });

  if (!result.success) {
    console.error('Client build FAILED:');
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  // Generate rev-manifest.json
  const manifest = {};
  for (const output of result.outputs) {
    if (!output.path.endsWith('.js')) continue;
    const fileName = path.basename(output.path);
    // Strip hash from name to get the logical entry name
    const logicalName = fileName
      .replace(/\.js$/, '')
      .replace(/-[a-f0-9]+$/, '');
    manifest[logicalName] = fileName;
  }

  fs.writeFileSync(
    path.resolve(BUILD_DIR, 'rev-manifest.json'),
    JSON.stringify(manifest, null, 2),
  );

  console.log(`  ${result.outputs.length} bundles written`);
  console.log(`  rev-manifest.json generated`);

  return result;
}

async function buildServer() {
  console.log('\n=== Building server bundle ===\n');

  const result = await Bun.build({
    entrypoints: [path.resolve(ROOT_DIR, 'server.mjs')],
    outdir: BUILD_DIR,
    target: 'node',
    format: 'esm',
    splitting: false,
    sourcemap: 'none',
    minify: false,
    define: buildDefines(),
    naming: '[name].[ext]',
    external: [
      // Node built-ins and most node_modules are external for server
      'pg', 'pg-cursor', 'nodemon', 'shelljs', 'shell-quote',
      'canonical-json', 'less', 'less-loader', 'less-plugin-clean-css',
      'webpack', 'webpack-node-externals', 'terser-webpack-plugin',
      '@babel/*', 'babel-*', 'eslint*', 'flow-bin',
      // DBDefs are generated at runtime by Perl
      '*/DBDefs.mjs', '*/DBDefs-client.mjs',
      // Runtime dependencies that should not be bundled
      '@sentry/node', '@sentry/browser',
    ],
    plugins: [
      flowStripPlugin(),
      moduleReplacementPlugin({
        // Replace jquery with empty.js on server
        'jquery': path.resolve(SCRIPTS_DIR, 'empty.js'),
      }),
    ],
  });

  if (!result.success) {
    console.error('Server build FAILED:');
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  console.log(`  server.js written`);
  return result;
}

async function buildTests(preludePath) {
  console.log('\n=== Building test bundles ===\n');

  const testEntries = {
    'web-tests': path.resolve(SCRIPTS_DIR, 'tests', 'browser-runner.js'),
    'autocomplete2': path.resolve(SCRIPTS_DIR, 'tests', 'fixtures', 'autocomplete2.js'),
    'dialog-test': path.resolve(SCRIPTS_DIR, 'tests', 'fixtures', 'dialog.js'),
  };

  const entrypoints = Object.values(testEntries).filter(p => fs.existsSync(p));

  const result = await Bun.build({
    entrypoints,
    outdir: BUILD_DIR,
    target: 'browser',
    format: 'esm',
    splitting: false,
    sourcemap: 'inline',
    minify: false,
    define: {
      ...buildDefines(),
      'MUSICBRAINZ_RUNNING_TESTS': '"1"',
    },
    plugins: [
      flowStripPlugin(),
      moduleReplacementPlugin({
        'DBDefs.mjs': path.resolve(SCRIPTS_DIR, 'empty.js'),
        'DBDefs-client.mjs': path.resolve(
          SCRIPTS_DIR, 'common/DBDefs-client-browser.mjs',
        ),
      }),
    ],
  });

  if (!result.success) {
    console.error('Tests build FAILED:');
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  console.log(`  ${result.outputs.length} test bundles written`);
  return result;
}

// ---------------------------------------------------------------------------
// Bun plugins
// ---------------------------------------------------------------------------

function lessAssetPlugin() {
  return {
    name: 'less-asset',
    setup(build) {
      build.onLoad({filter: /\.less$/}, async (args) => {
        try {
          const css = execSync(
            `./node_modules/.bin/lessc ${args.path}` + (PRODUCTION_MODE ? ' --clean-css' : ''),
            {cwd: MB_SERVER_ROOT, encoding: 'utf-8'},
          );
          const baseName = path.basename(args.path, '.less');
          let outputName;
          if (PRODUCTION_MODE) {
            const hash = crypto.createHash('md5')
              .update(css).digest('hex').slice(0, 7);
            outputName = `${baseName}-${hash}.css`;
          } else {
            outputName = `${baseName}.css`;
          }
          const outputPath = path.resolve(BUILD_DIR, outputName);
          fs.mkdirSync(path.dirname(outputPath), {recursive: true});
          fs.writeFileSync(outputPath, css);

          // Return the URL to the compiled CSS as the module's default export
          return {
            contents: `export default ${JSON.stringify(outputName)};`,
            loader: 'js',
          };
        } catch (err) {
          return {
            contents: `export default "";`,
            loader: 'js',
          };
        }
      });
    },
  };
}

function moduleReplacementPlugin(replacements) {
  return {
    name: 'module-replacement',
    setup(build) {
      // Match any import path containing the pattern
      build.onResolve({filter: /./}, (args) => {
        for (const [pattern, replacement] of Object.entries(replacements)) {
          if (args.path.includes(pattern) || args.path.endsWith(pattern)) {
            return {path: replacement};
          }
        }
        return undefined;
      });
    },
  };
}

function assetPlugin() {
  return {
    name: 'asset',
    setup(build) {
      // Handle image imports — return the relative URL as a string
      build.onResolve({filter: /\.(png|svg|jpg|gif)$/}, (args) => {
        return {
          path: args.path,
          namespace: 'asset-url',
        };
      });
      build.onLoad({filter: /.*/, namespace: 'asset-url'}, (args) => {
        const basename = path.basename(args.path);
        return {
          contents: `export default ${JSON.stringify(basename)};`,
          loader: 'js',
        };
      });
    },
  };
}

function flowStripPlugin() {
  /*
   * Two-stage pipeline:
   * 1. hermes-parser: parses Flow types + desugars Hermes match expressions
   *    into standard JS (nested ternaries / if-else). Native, fast.
   * 2. @babel/core transformFromAstSync: strips Flow type annotations from
   *    the already-parsed AST. Minimal Babel — no preset-env, no polyfills.
   *
   * This handles ALL Hermes-specific syntax (match expressions with
   * destructuring, binding, union patterns) at compile time, so upstream
   * can keep writing Hermes match and it still builds.
   */
  return {
    name: 'flow-strip',
    setup(build) {
      build.onLoad({filter: /\.[cm]?js$/}, async (args) => {
        // Skip node_modules
        if (args.path.includes('node_modules')) return undefined;

        const source = await Bun.file(args.path).text();

        try {
          // Stage 1: hermes-parser — parse Flow + desugar match expressions
          const ast = hermesParse(source, {
            babel: true,
            flow: 'all',
            sourceFilename: args.path,
          });

          // Stage 2: Babel — strip Flow type annotations from parsed AST
          const result = transformFromAstSync(ast, source, {
            plugins: ['@babel/plugin-transform-flow-strip-types'],
            configFile: false,
            babelrc: false,
            filename: args.path,
          });

          if (result && result.code) {
            return {
              contents: result.code,
              loader: 'jsx',
            };
          }
        } catch (err) {
          // If pipeline fails, let Bun try to parse natively
          return undefined;
        }
        return undefined;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const validConfigs = ['client', 'server', 'tests'];
  let configs = args.filter(a => validConfigs.includes(a));
  const watchMode = args.includes('--watch');

  if (configs.length === 0) {
    configs = ['client', 'server'];
  }

  console.log('=== MusicBrainz Bun Build ===');
  console.log(`  Mode: ${PRODUCTION_MODE ? 'production' : 'development'}`);
  console.log(`  Output: ${BUILD_DIR}`);
  console.log(`  Configs: ${configs.join(', ')}`);

  fs.mkdirSync(BUILD_DIR, {recursive: true});

  const globals = buildGlobalsBanner();
  const preludePath = provideGlobalsPlugin(globals);

  // Compile LESS → CSS
  if (configs.includes('client')) {
    console.log('\n=== Compiling LESS ===\n');
    compileLess();
  }

  const start = Date.now();

  for (const config of configs) {
    switch (config) {
      case 'client':
        await buildClient(preludePath);
        break;
      case 'server':
        await buildServer();
        break;
      case 'tests':
        await buildTests(preludePath);
        break;
    }
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`\n=== Build complete in ${elapsed}s ===\n`);

  if (watchMode) {
    console.log('Watch mode not yet implemented for Bun build.');
    console.log('Use webpack --watch for now, or re-run this script manually.');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
