#!/usr/bin/env node
/**
 * cv — CodeVision CLI
 *
 * Usage:
 *   cv init <slug>              Create project folder structure
 *   cv fetch <slug> [--full]    Print paths for AI context loading
 *   cv status [<slug>]          Print current project state
 *   cv lint [<slug>]            Validate structure and gate conditions
 *
 * All artifacts live at ~/.codevision/projects/<slug>/
 *
 * To install globally:
 *   chmod +x cv.js
 *   npm link   (from this directory)
 * Or run directly:
 *   node cv.js init my-project
 */

import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { cmdStories } from './cv-stories.js';

// ─── Constants ───────────────────────────────────────────────────────────────

const CV_ROOT = join(homedir(), '.codevision');
const PROJECTS_DIR = join(CV_ROOT, 'projects');
const CV_VERSION = '2.1.1';

const FOLDER_STRUCTURE = [
  'chronicles',
  'features',
  'specs',
  'tasks',
  'ledger',
  'components',
  'variables',
  'stakeholders',
  'contracts',
];

// Seeded empty files that must exist for other commands
const SEED_FILES = [
  { path: 'ledger/decisions.md',   content: '# Decision Ledger\n\n<!-- Entries written by /cv.* commands -->\n' },
  { path: 'ledger/changes.md',     content: '# Change Log\n\n<!-- Entries written by /cv.change -->\n' },
  { path: 'components/registry.md',content: '# Component Registry\n\n<!-- Entries written by /cv.component -->\n' },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function projectDir(slug) {
  return join(PROJECTS_DIR, slug);
}

function slugValid(slug) {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
}

function bold(str)  { return `\x1b[1m${str}\x1b[0m`; }
function green(str) { return `\x1b[32m${str}\x1b[0m`; }
function red(str)   { return `\x1b[31m${str}\x1b[0m`; }
function dim(str)   { return `\x1b[2m${str}\x1b[0m`; }
function yellow(str){ return `\x1b[33m${str}\x1b[0m`; }

function ok(msg)   { console.log(`  ${green('✓')} ${msg}`); }
function fail(msg) { console.log(`  ${red('✗')} ${msg}`); }
function info(msg) { console.log(`  ${dim('·')} ${msg}`); }
function warn(msg) { console.log(`  ${yellow('!')} ${msg}`); }

function die(msg) {
  console.error(`\n${red('Error:')} ${msg}\n`);
  process.exit(1);
}

function isoNow() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// ─── Commands ─────────────────────────────────────────────────────────────────

/**
 * cv init <slug>
 *
 * Creates the full project folder structure and seed files.
 * Idempotent — safe to run on an existing project (skips existing paths).
 */
function cmdInit(args) {
  const slug = args[0];

  if (!slug) {
    die('Usage: cv init <slug>\n  Example: cv init aiko-health');
  }

  if (!slugValid(slug)) {
    die(
      `"${slug}" is not a valid slug.\n` +
      '  Slugs must be lowercase letters, numbers, and hyphens only.\n' +
      '  Examples: aiko-health, cosplans, my-app'
    );
  }

  const dir = projectDir(slug);
  const isNew = !existsSync(dir);

  console.log(`\n${bold('CodeVision')} ${dim(`v${CV_VERSION}`)}\n`);

  if (!isNew) {
    warn(`Project "${slug}" already exists at ${dim(dir)}`);
    warn('Running in idempotent mode — creating any missing paths.\n');
  } else {
    console.log(`${bold('Initializing')} ${green(slug)}\n`);
  }

  // Create root if needed
  mkdirSync(PROJECTS_DIR, { recursive: true });

  // Create all subdirectories
  for (const folder of FOLDER_STRUCTURE) {
    const target = join(dir, folder);
    if (!existsSync(target)) {
      mkdirSync(target, { recursive: true });
      ok(folder + '/');
    } else {
      info(folder + '/  (exists)');
    }
  }

  // Create seed files
  console.log('');
  for (const { path: relPath, content } of SEED_FILES) {
    const target = join(dir, relPath);
    if (!existsSync(target)) {
      writeFileSync(target, content, 'utf8');
      ok(relPath);
    } else {
      info(`${relPath}  (exists)`);
    }
  }

  // Write a minimal status.toon if it doesn't exist
  const statusPath = join(dir, 'status.toon');
  if (!existsSync(statusPath)) {
    const statusContent = [
      `project: ${slug}`,
      `phase: discovery`,
      `active_feature_id: null`,
      `paused: false`,
      `created_at: ${isoNow()}`,
      `codevision_version: ${CV_VERSION}`,
    ].join('\n') + '\n';
    writeFileSync(statusPath, statusContent, 'utf8');
    ok('status.toon');
  } else {
    info('status.toon  (exists)');
  }

  // Print next step
  console.log(`
${bold('Done.')} Project structure created at:
${dim(dir)}

${bold('Next step:')} Open your AI assistant and run:

  ${green('/cv.init')}

This will define your project mission and configuration.
`);
}

/**
 * cv fetch <slug> [--full]
 *
 * Prints the artifact paths that should be loaded into AI context.
 * Default: phase-aware (only relevant artifacts for current phase).
 * --full: all artifacts.
 *
 * Output is intended to be piped into an AI context loader or copied
 * into a Cursor/Claude project context configuration.
 */
function cmdFetch(args) {
  const slug = args.find(a => !a.startsWith('--'));
  const full = args.includes('--full');

  if (!slug) die('Usage: cv fetch <slug> [--full]');

  const dir = projectDir(slug);
  if (!existsSync(dir)) {
    die(`Project "${slug}" not found.\n  Run: cv init ${slug}`);
  }

  // Read current phase from status.toon
  const statusPath = join(dir, 'status.toon');
  let phase = 'discovery';
  if (existsSync(statusPath)) {
    const lines = readFileSync(statusPath, 'utf8').split('\n');
    const phaseLine = lines.find(l => l.startsWith('phase:'));
    if (phaseLine) phase = phaseLine.split(':')[1].trim();
  }

  // Phase → relevant artifacts
  const PHASE_ARTIFACTS = {
    discovery:   ['mission.md', 'status.toon', 'chronicles/'],
    planning:    ['mission.md', 'status.toon', 'chronicles/', 'features/'],
    clarify:     ['mission.md', 'status.toon', 'features/', 'chronicles/'],
    design:      ['mission.md', 'status.toon', 'features/', 'specs/'],
    engineering: ['mission.md', 'status.toon', 'features/', 'specs/', 'tasks/'],
    review:      ['mission.md', 'status.toon', 'features/', 'specs/', 'tasks/', 'ledger/'],
    done:        ['mission.md', 'status.toon', 'ledger/'],
  };

  const ALL_ARTIFACTS = [
    'mission.md', 'status.toon', 'config.toon',
    'chronicles/', 'features/', 'specs/', 'tasks/',
    'ledger/', 'components/', 'variables/', 'contracts/',
  ];

  const artifacts = full ? ALL_ARTIFACTS : (PHASE_ARTIFACTS[phase] || ALL_ARTIFACTS);

  console.log(`\n${bold('cv fetch')} ${green(slug)} ${full ? '(full)' : `(phase: ${phase})`}\n`);
  console.log('Artifacts to load into AI context:\n');

  for (const artifact of artifacts) {
    const fullPath = join(dir, artifact);
    if (existsSync(fullPath)) {
      console.log(`  ${green('✓')} ${fullPath}`);
    } else {
      console.log(`  ${dim('·')} ${fullPath}  ${dim('(not yet created)')}`);
    }
  }

  console.log(`\n${dim('Tip: Pass these paths to your AI context loader, or copy into Cursor / Claude project context.')}\n`);
}

/**
 * cv status [<slug>]
 *
 * Prints the current state of a project without invoking AI.
 */
function cmdStatus(args) {
  const slug = args[0];

  if (!slug) {
    // List all projects
    if (!existsSync(PROJECTS_DIR)) {
      console.log('\nNo projects found. Run: cv init <slug>\n');
      return;
    }
    const projects = readdirSync(PROJECTS_DIR, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);

    if (!projects.length) {
      console.log('\nNo projects found. Run: cv init <slug>\n');
      return;
    }

    console.log(`\n${bold('CodeVision Projects')}\n`);
    for (const p of projects) {
      const statusPath = join(PROJECTS_DIR, p, 'status.toon');
      let phase = 'unknown';
      if (existsSync(statusPath)) {
        const lines = readFileSync(statusPath, 'utf8').split('\n');
        const pl = lines.find(l => l.startsWith('phase:'));
        if (pl) phase = pl.split(':')[1].trim();
      }
      console.log(`  ${green(p)}  ${dim(phase)}`);
    }
    console.log('');
    return;
  }

  const dir = projectDir(slug);
  if (!existsSync(dir)) die(`Project "${slug}" not found.`);

  const statusPath = join(dir, 'status.toon');
  if (!existsSync(statusPath)) die(`status.toon not found in ${dir}`);

  console.log(`\n${bold('Status')} — ${green(slug)}\n`);
  const lines = readFileSync(statusPath, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    const [key, ...rest] = line.split(':');
    const val = rest.join(':').trim();
    if (val && val !== 'null') {
      console.log(`  ${bold(key.trim().padEnd(22))} ${val}`);
    }
  }
  console.log('');
}

/**
 * cv lint [<slug>]
 *
 * Validates folder structure and gate conditions.
 * Exits with code 1 if any blocking issues are found.
 */
function cmdLint(args) {
  const slug = args[0];
  if (!slug) die('Usage: cv lint <slug>');

  const dir = projectDir(slug);
  if (!existsSync(dir)) die(`Project "${slug}" not found.\n  Run: cv init ${slug}`);

  console.log(`\n${bold('cv lint')} — ${green(slug)}\n`);

  let errors = 0;
  let warnings = 0;

  // Check required root files
  const required = ['mission.md', 'status.toon'];
  for (const f of required) {
    const p = join(dir, f);
    if (existsSync(p)) {
      ok(f);
    } else {
      fail(`${f}  ${red('MISSING — required before any command')}`);
      errors++;
    }
  }

  // Check required folders
  for (const folder of FOLDER_STRUCTURE) {
    const p = join(dir, folder);
    if (!existsSync(p)) {
      warn(`${folder}/  ${yellow('missing')}`);
      warnings++;
    }
  }

  // Check features and their gate conditions
  const featuresDir = join(dir, 'features');
  if (existsSync(featuresDir)) {
    const feats = readdirSync(featuresDir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);

    if (feats.length > 0) {
      console.log(`\n${bold('Feature Gates')}\n`);
      for (const feat of feats) {
        const featDir = join(featuresDir, feat);
        const approvalsPath = join(featDir, 'approvals.toon');

        let approvals = {};
        if (existsSync(approvalsPath)) {
          // Parse simple toon: "prd\n  status: approved"
          const raw = readFileSync(approvalsPath, 'utf8');
          let current = null;
          for (const line of raw.split('\n')) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            if (!line.startsWith(' ') && !line.startsWith('\t')) {
              current = trimmed.replace(':', '');
              approvals[current] = {};
            } else if (current && trimmed.startsWith('status:')) {
              approvals[current].status = trimmed.split(':')[1].trim();
            }
          }
        }

        const getStatus = (key) => approvals[key]?.status ?? 'missing';
        const prdStatus = getStatus('prd');
        const erdStatus = getStatus('erd');
        const specStatus = getStatus('spec');

        const statusIcon = (s) => s === 'approved' ? green('approved') : s === 'pending' ? yellow('pending') : s === 'missing' ? dim('—') : dim(s);

        console.log(`  ${bold(feat)}`);
        console.log(`    prd    ${statusIcon(prdStatus)}`);
        console.log(`    erd    ${statusIcon(erdStatus)}${prdStatus !== 'approved' ? dim('  (blocked: prd not approved)') : ''}`);
        console.log(`    spec   ${statusIcon(specStatus)}${(prdStatus !== 'approved' || erdStatus !== 'approved') ? dim('  (blocked: prd + erd required)') : ''}`);

        if (prdStatus !== 'approved' && existsSync(join(featDir, 'prd.md'))) {
          warn(`${feat}: prd.md exists but is not approved`);
          warnings++;
        }
      }
    }
  }

  // Summary
  console.log('');
  if (errors === 0 && warnings === 0) {
    console.log(`${green('All checks passed.')}\n`);
  } else {
    if (errors > 0) console.log(`${red(`${errors} error(s) found — blocking.`)}`);
    if (warnings > 0) console.log(`${yellow(`${warnings} warning(s) found.`)}`);
    console.log('');
  }

  if (errors > 0) process.exit(1);
}

// ─── Router ───────────────────────────────────────────────────────────────────

const [,, command, ...rest] = process.argv;

const COMMANDS = {
  init:    cmdInit,
  fetch:   cmdFetch,
  status:  cmdStatus,
  lint:    cmdLint,
  stories: cmdStories,
};

if (!command || command === '--help' || command === '-h') {
  console.log(`
${bold('cv')} — CodeVision CLI v${CV_VERSION}

${bold('Usage:')}
  cv init <slug>              Create project folder structure
  cv fetch <slug> [--full]    Show artifacts to load into AI context
  cv status [<slug>]          Print project state
  cv lint <slug>              Validate structure and gate conditions
  cv stories <slug> <source>  Parse a story document into CHR files
                              source: .md .txt .docx or Google Docs URL
                              --interactive  Full Q&A per story before writing

${bold('Examples:')}
  cv init aiko-health
  cv fetch aiko-health
  cv fetch aiko-health --full
  cv lint aiko-health

${bold('Artifact store:')} ~/.codevision/projects/
`);
  process.exit(0);
}

const handler = COMMANDS[command];
if (!handler) {
  die(`Unknown command: "${command}"\nRun cv --help for usage.`);
}

handler(rest);
