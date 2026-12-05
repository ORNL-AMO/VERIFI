# VERIFI release process

This guide describes how VERIFI's GitHub Actions workflows build and deploy the web and Electron distributions. The workflow files are the source of truth for runner labels, action versions, artifact retention, secrets, and packaging commands.

## Release invariant

Production web deployment must not start until both the production web bundle and the complete Electron release have succeeded for the same workflow run and commit.

```text
Tests ─┬─ Web build ───────────────┐
       └─ Desktop release ─────────┴─ Production web deploy
```

The desktop gate includes the Electron renderer build, macOS packaging and notarization, Windows and Linux packaging, Windows signing, release-artifact collection, and creation of the draft GitHub Release. A failure or cancellation anywhere in that chain prevents production web deployment. The already-deployed production site is not modified.

Development web deployment does not depend on Electron packaging because desktop releases run only from `master`.

Every change to `master` is an intentional release. The release-policy job checks the proposed version against the pull request base before merge and against the pre-push `master` commit after merge. It requires the version to increase according to SemVer precedence, requires `package.json` and `package-lock.json` to agree, and checks that both the preceding installer's `v<version>` tag and the `production-complete/v<version>` tag point to the exact preceding commit. The completion tag is a Git ref and remains available after Actions history expires. A production retry can reuse tags that already point to its own commit.

## Triggers and job flow

The caller workflow is [`.github/workflows/main.yml`](../.github/workflows/main.yml).

### Pull requests

Pull requests targeting `develop` or `master` run the test and release-policy gates. The policy always checks version-file consistency; pull requests to `master` must also propose a higher, non-conflicting release version and cannot proceed while the preceding release is unfinished. Release jobs are skipped.

### Development pushes

A push to `develop` follows this sequence:

```text
Tests → Web build → Development web deployment
```

The release-policy job verifies that the package and lockfile versions agree. The desktop job is intentionally skipped. The web-deployment condition uses `always()` so GitHub evaluates the development path despite that skipped dependency; it still requires the web build to succeed.

### Production pushes

A push to `master` must pass the release-policy and test jobs. It then runs the web build and [desktop release workflow](../.github/workflows/release_desktop.yml) in parallel. The [web deployment workflow](../.github/workflows/deploy_web.yml) starts only when the web build and the entire desktop workflow both report success.

The desktop workflow creates a draft GitHub Release whose tag and generated notes are pinned to the workflow run's immutable commit. A core maintainer reviews its installers and generated notes before publishing it.

After successful production web deployment, `record_production_completion` tags that same commit with `production-complete/v<version>`. The job can be retried safely for that commit. Development and QA deploys do not create completion tags.

### Manual dispatch

Manual dispatch on `master` runs the production flow only. Manual dispatch on other refs runs QA after the tests pass, and a run on `develop` also runs the development flow. QA uses the `dist` artifact, and the development web build uses `web-dist`.

To run the production flow manually, start a fresh **CI/CD → Run workflow** on `master`. That run skips `release_policy`, including the version advancement and predecessor checks. The test job still verifies that the selected commit's package and lockfile versions agree and that any tags for its version belong to that commit. Production deployment requires a successful test job, web build, and complete desktop release. After the web deployment succeeds, the workflow records the selected commit's production completion tag.

## Artifacts and ownership

On-demand desktop QA uses the separate [desktop pre-release workflow](desktop-prerelease.md). It shares packaging/signing with production but cannot publish a release or deploy the website. Build-only results prove package production; full installed-app runs exercise real updates and data preservation. Trusted metadata reporting enforces exact-candidate upgrade evidence after default-branch registration and required-check configuration. Signed baseline and upgrade matrices remain rollout requirements.

The [build template](../.github/workflows/template_build.yml) creates `web-dist` for the release web deployment and `dist` for QA. The deployment workflow only consumes the appropriate artifact; it never rebuilds the application.

The desktop workflow owns its renderer and installer artifacts. Refer to its upload steps for the current platform outputs rather than copying that changing inventory into documentation.

Desktop dependency installation uses `npm ci`. Packaging jobs explicitly verify the Electron binary because recent Electron packages download it on demand. Windows packaging reads only the public signing certificate's common name to embed the updater's expected publisher; private-key signing stays on the existing signing runner. A Windows verification job checks Authenticode trust and the publisher before the finalization job regenerates metadata and blockmaps from the signed installer. macOS metadata and blockmaps are regenerated after notarization and stapling. Both paths verify final file sizes, checksums, and external blockmap contents before releasing artifacts. No unsigned Windows blockmap is included in release assets. See [desktop maintenance](electron-maintenance.md) for local checks without signing credentials and signed release acceptance.

Artifacts expire according to the `retention-days` values on their upload steps. When retrying a deployment, first confirm its required artifacts are still available in the workflow run. If they have expired, rerun the full workflow so deployment cannot consume output from a different commit.

## macOS hosted runner and verification

The [desktop workflow](../.github/workflows/release_desktop.yml) pins macOS packaging to `macos-26`, an Apple Silicon hosted runner, and installs the Node version configured by the project. It continues to produce universal Intel/Apple Silicon installers. The build-host migration tracked in [#2825](https://github.com/ORNL-AMO/VERIFI/issues/2825) does not intentionally change supported application OS versions; the Electron upgrade remains separate in [#2530](https://github.com/ORNL-AMO/VERIFI/issues/2530).

Before notarization, the job uses `lipo "$executable" -verify_arch x86_64 arm64` to check the packaged executable and `codesign --verify --deep --strict` to verify the application signature. It requires exactly one matching DMG, an `Accepted` notarization response, and successful stapling and ticket validation before uploading the macOS artifacts.

The first production run after the migration must confirm dependency installation, universal packaging, signing, notarization, artifact collection, and draft-release creation succeed. Confirm production web deployment starts only after the desktop workflow succeeds. Before publishing the draft, review its installers, blockmaps, and updater metadata, then install and launch the Mac package on Intel and Apple Silicon, including a supported older macOS version. These signing and installer checks require the production workflow and maintainer verification; pull-request checks do not exercise them.

GitHub retired macOS 14 runners on November 2, 2026. Fix and retry a failed release under the existing release policy rather than reverting to the retired runner. See the [retirement notice](https://github.blog/changelog/2026-10-01-github-actions-macos-14-runner-image-retirement/) and [runner reference](https://github.com/actions/runner-images#available-images).

## Concurrent releases

Runs from `master` share the `verifi-production-release` concurrency group, which prevents simultaneous signing, notarization, draft creation, and deployment. GitHub does not guarantee FIFO ordering for runs waiting on a concurrency group. On an automatic production run, the release-policy guard checks the preceding `master` commit's installer and production completion tags before a later commit can build or deploy. Development and pull-request runs use run-specific groups and remain parallel.

If GitHub starts a later production push first, its sequence guard fails without publishing anything. Complete the earlier release, then rerun the failed later workflow. If a queued release is no longer valid, cancel it deliberately and confirm which commit should be released next.

### Initial completion tag

Before opening the first promotion pull request using the new guard, a core maintainer verifies that the current `master` commit produced the published desktop installers and successfully reached production web. Confirm that its installer tag points to that commit, then push the initial completion tag from a checkout with that commit and permission to create tags on `origin`.

```sh
version='<verified release version>'
commit='<verified full commit SHA>'
git push origin "${commit}:refs/tags/production-complete/v${version}"
```

If the current release is still in progress, finish it before recording completion. Subsequent releases write their own completion tags automatically.

## Branch policy

`develop` is the integration branch and `master` is the release branch. Protect both branches in GitHub so changes require a pull request, the required test and release-policy checks, resolved review conversations, and the configured approvals. Disable force pushes and branch deletion. A production hotfix may target `master` without first merging to `develop`, but it must still use a reviewed pull request and pass the same checks.

Do not merge documentation-only, administrative, or unrelated changes directly to `master`; every push starts a production release. Put those changes on `develop` and include them in the next planned promotion.

## Normal release process

1. Use the release epic and milestone as the source of truth for scope. Confirm every included issue has the required QA approval and that deferred work is removed from the release scope.
2. Create a release-preparation branch from `develop` and open a pull request back into `develop`.
3. In that pull request, update the approved version in both `package.json` and `package-lock.json`, reference the release epic, and include only release-preparation changes.
4. After the release-preparation pull request passes review and required checks, merge it into `develop`.
5. Open a promotion pull request from `develop` to `master`. Do not add release-only code changes to this pull request; any correction returns to `develop` first.
6. Confirm the promotion diff, version, epic scope, QA status, and required checks, then merge it into `master`.
7. Monitor the release-policy and test gates, parallel web build, and full desktop workflow.
8. Confirm production web deployment starts only after the desktop workflow and draft GitHub Release succeed. Check that the completion job records the deployed commit before publishing the draft.
9. Verify the production web application and review the draft release's installers and generated notes, then publish the draft GitHub Release.

Referencing or labeling an epic is issue-tracking metadata. The `v<version>` Git tag created by the release workflow is a separate release identifier.

## Emergency patch release

Use this path only when a vital fix cannot wait for the normal `develop` promotion:

1. Create a hotfix branch from the current `master` commit.
2. Implement the smallest safe fix and its focused regression coverage.
3. Advance the patch version in both `package.json` and `package-lock.json`; never reuse or replace an already released version.
4. Open a pull request from the hotfix branch to `master`, reference the incident or issue, and require the normal review and test checks.
5. Merge the pull request and follow the same pipeline monitoring, production verification, draft review, and publication steps as a normal release.
6. Immediately forward-port the released fix into `develop` through a pull request or a deliberate cherry-pick. Resolve version-file conflicts according to the version policy below, and do not allow later development to regress the fix.

## Version policy

`master` contains the exact latest released version. `develop` may retain that base version until the next release target is approved; development-server builds append the commit SHA so deployed development builds remain identifiable. The release-preparation pull request sets the next exact version. There is no required post-release version-bump pull request unless the next release version is already known and the team wants to record it early.

## Failure and retry behavior

- A test or web-build failure prevents all web deployment for that run.
- A missing or mismatched preceding installer or production completion tag prevents a later production push from building or deploying.
- A desktop build, packaging, signing, notarization, upload, or draft-release failure prevents production web deployment.
- A development deployment does not depend on the skipped desktop job.
- If the desktop gate fails, fix the underlying problem and rerun the failed jobs and their dependents. Confirm `web_deploy` runs only after the desktop caller reports success.
- If web deployment fails after the desktop gate succeeds, rerun the failed deployment while `web-dist` is retained. Rerun the full workflow after artifact expiration.
- If production web deployment succeeds and only the completion job fails, rerun the completion job. If the tag points to another commit, investigate before retrying.
- Never substitute an artifact from another workflow run or commit to bypass the gate.

The [deployment template](../.github/workflows/template_deploy.yml) archives the currently deployed web directory before replacing its contents when a backup directory is configured. Rollback is not automated; a core maintainer must select and restore the correct server backup using the approved infrastructure procedure.

For required local checks before merging a workflow change, see the [testing guide](testing.md#commands-and-ci).
