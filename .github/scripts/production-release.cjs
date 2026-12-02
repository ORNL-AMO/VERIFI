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

function predecessorTag(commit) {
  return `production-predecessor/${commit}`;
}

function previousCommit(event, currentCommit) {
  if (event === 'workflow_dispatch') {
    const recorded = tagCommit(predecessorTag(currentCommit));
    if (recorded) return recorded;
  }
  const refs = {
    push: process.env.BEFORE_SHA,
    pull_request: process.env.BASE_SHA,
    workflow_dispatch: `${currentCommit}^1`,
  };
  const ref = refs[event];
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

function recordTag(tag, commit) {
  const taggedCommit = tagCommit(tag);
  if (taggedCommit && taggedCommit !== commit) {
    throw new Error(`Tag ${tag} already belongs to commit ${taggedCommit}.`);
  }
  const ref = `refs/tags/${tag}`;
  git('push', 'origin', `${taggedCommit ? ref : commit}:${ref}`);
  console.log(`Recorded ${tag} on ${commit}.`);
}

function recordPredecessor(commit) {
  const previous = previousCommit('push', commit);
  const firstParent = git('rev-parse', '--verify', `${commit}^1`);
  if (previous !== firstParent) {
    recordTag(predecessorTag(commit), previous);
  }
}

try {
  const commit = git('rev-parse', 'HEAD');
  switch (process.argv[2]) {
    case 'verify':
      verifyRelease(process.env.GITHUB_EVENT_NAME, commit, versionAt(commit));
      break;
    case 'record':
      recordTag(completionTag(versionAt(commit)), commit);
      break;
    case 'record-predecessor':
      recordPredecessor(commit);
      break;
    default:
      throw new Error('Usage: production-release.cjs verify | record | record-predecessor');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
