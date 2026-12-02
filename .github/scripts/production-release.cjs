const { execFileSync } = require('node:child_process');
const { parseSemVer, validateVersionAdvance } = require('./check-release-version.cjs');

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function versionAt(commit) {
  const { version } = JSON.parse(git('show', `${commit}:package.json`));
  parseSemVer(version);
  return version;
}

function tagCommit(tag) {
  const ref = `refs/tags/${tag}`;
  if (git('for-each-ref', '--format=%(refname)', ref) !== ref) {
    return undefined;
  }
  return git('rev-parse', '--verify', `${ref}^{commit}`);
}

function completionTag(version) {
  return `production-complete/v${version}`;
}

function manualPreviousRef(currentCommit) {
  const firstParent = `${currentCommit}^1`;
  const requested = process.env.PREVIOUS_RELEASE_SHA;
  if (!requested) return firstParent;

  const ancestors = git('rev-list', '--first-parent', firstParent).split('\n');
  const previousIndex = ancestors.indexOf(requested);
  if (previousIndex === -1) {
    throw new Error('The previous_release_sha must be the full SHA of a first-parent ancestor of the release commit.');
  }

  for (const ancestor of ancestors.slice(0, previousIndex)) {
    const version = versionAt(ancestor);
    if (tagCommit(`v${version}`) === ancestor || tagCommit(completionTag(version)) === ancestor) {
      throw new Error(`The previous_release_sha would skip the tagged release v${version} at ${ancestor}.`);
    }
  }
  return requested;
}

function previousCommit(event, currentCommit) {
  const refs = {
    push: process.env.BEFORE_SHA,
    pull_request: process.env.BASE_SHA,
  };
  const ref = event === 'workflow_dispatch' ? manualPreviousRef(currentCommit) : refs[event];
  if (!ref) {
    throw new Error(`Missing previous production commit for event '${event}'.`);
  }
  return git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);
}

function verifyRelease(event, commit, version) {
  const previous = previousCommit(event, commit);
  const previousVersion = versionAt(previous);
  validateVersionAdvance(version, previousVersion);

  const previousInstallerTag = `v${previousVersion}`;
  if (tagCommit(previousInstallerTag) !== previous) {
    throw new Error(`Previous release ${previousInstallerTag} must tag commit ${previous} before this release can proceed.`);
  }
  const previousCompletionTag = completionTag(previousVersion);
  if (tagCommit(previousCompletionTag) !== previous) {
    throw new Error(`Tag ${previousCompletionTag} must point to ${previous} to confirm its production deployment. See docs/release-process.md for rollout and recovery.`);
  }

  for (const tag of [`v${version}`, completionTag(version)]) {
    const taggedCommit = tagCommit(tag);
    if (taggedCommit && (event === 'pull_request' || taggedCommit !== commit)) {
      throw new Error(`Tag ${tag} already belongs to commit ${taggedCommit}. Choose a new release version.`);
    }
  }
}

function recordCompletion(commit, version) {
  const tag = completionTag(version);
  const taggedCommit = tagCommit(tag);
  if (taggedCommit && taggedCommit !== commit) {
    throw new Error(`Tag ${tag} already belongs to commit ${taggedCommit}.`);
  }
  const ref = `refs/tags/${tag}`;
  git('push', 'origin', `${taggedCommit ? ref : commit}:${ref}`);
  console.log(`Recorded ${tag} on ${commit}.`);
}

try {
  const commit = git('rev-parse', 'HEAD');
  const version = versionAt(commit);
  switch (process.argv[2]) {
    case 'verify':
      verifyRelease(process.env.GITHUB_EVENT_NAME, commit, version);
      break;
    case 'record':
      recordCompletion(commit, version);
      break;
    default:
      throw new Error('Usage: production-release.cjs verify | record');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
