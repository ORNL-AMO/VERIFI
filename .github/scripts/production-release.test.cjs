const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');

const script = join(__dirname, 'production-release.cjs');
const previousTag = 'production-complete/v0.16.4-beta';
const currentTag = 'production-complete/v0.16.5-beta';

function releaseRepository(t, { multiCommitPromotion = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'verifi-release-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  function git(...args) {
    return execFileSync('git', args, { cwd: directory, encoding: 'utf8' }).trim();
  }

  function commitVersion(version) {
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ version }));
    git('add', 'package.json');
    git('commit', '-qm', `Release ${version}`);
    return git('rev-parse', 'HEAD');
  }

  git('init', '-q', '-b', 'master');
  git('config', 'user.name', 'VERIFI Test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'commit.gpgSign', 'false');
  git('config', 'tag.gpgSign', 'false');
  const previous = commitVersion('0.16.4-beta');
  git('tag', '-am', 'Previous desktop release', 'v0.16.4-beta');
  git('switch', '-qc', 'develop');
  commitVersion('0.16.5-beta');
  if (multiCommitPromotion) git('commit', '--allow-empty', '-qm', 'Finish promotion');
  git('switch', '-q', 'master');
  if (multiCommitPromotion) {
    git('merge', '--ff-only', '-q', 'develop');
  } else {
    git('merge', '--no-ff', '-qm', 'Promote the next release', 'develop');
  }
  const current = git('rev-parse', 'HEAD');

  function run(command, event, eventEnv = {}) {
    const { status, stderr } = spawnSync(process.execPath, [script, command], {
      cwd: directory,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_EVENT_NAME: event, BEFORE_SHA: '', BASE_SHA: '', ...eventEnv },
    });
    return { status, stderr };
  }

  function setUpRemote() {
    git('init', '-q', '--bare', 'origin.git');
    git('remote', 'add', 'origin', join(directory, 'origin.git'));
  }

  return { git, commitVersion, current, previous, run, setUpRemote };
}

test('release ordering uses the previous commit tag without Actions history for each production trigger', (t) => {
  const { git, current, previous, run } = releaseRepository(t);
  git('tag', `production-predecessor/${current}`, previous);
  const events = [
    ['push', { BEFORE_SHA: previous }],
    ['pull_request', { BASE_SHA: previous }],
    ['workflow_dispatch', {}],
  ];
  for (const [event, eventEnv] of events) {
    const result = run('verify', event, eventEnv);
    assert.equal(result.status, 1, event);
    assert.match(result.stderr, /production-complete\/v0\.16\.4-beta must point to/);
  }

  git('tag', '-am', 'Previous production deployment', previousTag, previous);
  for (const [event, eventEnv] of events) {
    const result = run('verify', event, eventEnv);
    assert.equal(result.status, 0, `${event}: ${result.stderr}`);
  }
});

test('the previous completion and installer tags must each match the exact previous release commit', (t) => {
  const { git, current, previous, run } = releaseRepository(t);
  git('tag', previousTag, current);
  const mismatchedCompletion = run('verify', 'push', { BEFORE_SHA: previous });
  assert.equal(mismatchedCompletion.status, 1);
  assert.match(mismatchedCompletion.stderr, /production-complete\/v0\.16\.4-beta must point to/);

  git('tag', '-f', previousTag, previous);
  git('tag', '-f', 'v0.16.4-beta', current);
  const mismatchedInstaller = run('verify', 'push', { BEFORE_SHA: previous });
  assert.equal(mismatchedInstaller.status, 1);
  assert.match(mismatchedInstaller.stderr, /Previous release v0\.16\.4-beta must tag commit/);
});

test('a production retry can reuse the current commit tags, while a pull request cannot reuse the version', (t) => {
  const { git, current, previous, run } = releaseRepository(t);
  git('tag', previousTag, previous);
  git('tag', 'v0.16.5-beta', current);
  git('tag', currentTag, current);

  const unrecorded = run('verify', 'workflow_dispatch');
  assert.equal(unrecorded.status, 1);
  assert.match(unrecorded.stderr, /Missing production-predecessor\//);

  git('tag', `production-predecessor/${current}`, previous);
  const retry = run('verify', 'workflow_dispatch');
  assert.equal(retry.status, 0, retry.stderr);
  const pullRequest = run('verify', 'pull_request', { BASE_SHA: previous });
  assert.equal(pullRequest.status, 1);
  assert.match(pullRequest.stderr, /Tag v0\.16\.5-beta already belongs to/);
});

test('manual recovery uses the recorded push boundary for a multi-commit promotion', (t) => {
  const { git, current, previous, run, setUpRemote } = releaseRepository(t, { multiCommitPromotion: true });
  setUpRemote();
  git('tag', previousTag, previous);
  const eventEnv = { BEFORE_SHA: previous };
  const push = run('verify', 'push', eventEnv);
  assert.equal(push.status, 0, push.stderr);

  const withoutPredecessor = run('verify', 'workflow_dispatch');
  assert.equal(withoutPredecessor.status, 1);
  assert.match(withoutPredecessor.stderr, /Missing production-predecessor\//);

  for (const attempt of [1, 2]) {
    const result = run('record-predecessor', 'push', eventEnv);
    assert.equal(result.status, 0, `Attempt ${attempt}: ${result.stderr}`);
  }
  const ref = `refs/tags/production-predecessor/${current}`;
  assert.equal(git('--git-dir=origin.git', 'rev-parse', ref), previous);
  git('fetch', '-q', '--tags', 'origin');
  const recovery = run('verify', 'workflow_dispatch');
  assert.equal(recovery.status, 0, recovery.stderr);
});

test('manual recovery cannot skip an unfinished previous promotion', (t) => {
  const { git, commitVersion, current, previous, run, setUpRemote } = releaseRepository(t);
  setUpRemote();
  git('tag', previousTag, previous);
  const firstPush = run('record-predecessor', 'push', { BEFORE_SHA: previous });
  assert.equal(firstPush.status, 0, firstPush.stderr);
  assert.equal(git('--git-dir=origin.git', 'rev-parse', `refs/tags/production-predecessor/${current}`), previous);

  commitVersion('0.16.6-beta');
  git('commit', '--allow-empty', '-qm', 'Finish next promotion');
  const eventEnv = { BEFORE_SHA: current };
  const nextPush = run('record-predecessor', 'push', eventEnv);
  assert.equal(nextPush.status, 0, nextPush.stderr);
  git('fetch', '-q', '--tags', 'origin');

  const push = run('verify', 'push', eventEnv);
  const recovery = run('verify', 'workflow_dispatch');
  assert.equal(push.status, 1);
  assert.equal(recovery.status, 1);
  assert.match(push.stderr, /Previous release v0\.16\.5-beta must tag commit/);
  assert.equal(recovery.stderr, push.stderr);
});

test('the recorder pushes the exact release commit and is safe to retry', (t) => {
  const { git, current, run, setUpRemote } = releaseRepository(t);
  setUpRemote();
  for (const attempt of [1, 2]) {
    const result = run('record');
    assert.equal(result.status, 0, `Attempt ${attempt}: ${result.stderr}`);
    assert.equal(git('--git-dir=origin.git', 'rev-parse', `refs/tags/${currentTag}^{commit}`), current);
  }
  git('fetch', '-q', '--tags', 'origin');
  const result = run('record');
  assert.equal(result.status, 0, result.stderr);
});

test('a conflicting completion tag blocks release and cannot be overwritten', (t) => {
  const { git, previous, run, setUpRemote } = releaseRepository(t);
  setUpRemote();
  git('tag', previousTag, previous);
  git('tag', currentTag, previous);
  git('push', '-q', 'origin', `refs/tags/${currentTag}`);

  const preflight = run('verify', 'push', { BEFORE_SHA: previous });
  assert.equal(preflight.status, 1);
  assert.match(preflight.stderr, /production-complete\/v0\.16\.5-beta already belongs to/);

  git('tag', '-d', currentTag);
  const record = run('record');
  assert.equal(record.status, 1);
  assert.equal(git('--git-dir=origin.git', 'rev-parse', `refs/tags/${currentTag}^{commit}`), previous);
});
