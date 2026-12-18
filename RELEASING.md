# Releasing a Core package

Each package has an independent version. A merge to main runs checks. Publishing requires a manual workflow dispatch.

| Package | Version command for the next patch | Example release tag |
| --- | --- | --- |
| @akariworks/key | `npm run version:key -- patch` | `key@0.1.0` |
| @akariworks/queue | `npm run version:queue -- patch` | `queue@0.1.0` |
| @akariworks/batch | `npm run version:batch -- patch` | `batch@0.1.0` |
| @akariworks/subscription | `npm run version:subscription -- patch` | `subscription@0.1.0` |
| @akariworks/single-flight | `npm run version:single-flight -- patch` | `single-flight@0.1.0` |

1. Select the package and stable version. For a first release use the prepared version. Otherwise choose the appropriate version increment and update that package's changelog.
2. Run `npm run setup` and `npm run check` with Node 24. Inspect the selected tarball in `artifacts/`. All packages are tested in separate installations. Only the selected tarball is uploaded by the publish workflow.
3. Merge reviewed changes and check CI. Check the package name, version and npm access. Verify that the selected version has not already shipped. The website guide should be ready for the same version.
4. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) separately for each package using repository `akariworks-dev/core` and workflow `publish.yml`. Check the first-use deadline for a new configuration. Use npm 11.5.1 or later. If an initial release requires interactive publishing, use the reviewed tarball from the release commit with `npm publish ./artifacts/akariworks-queue-0.1.0.tgz --access public --ignore-scripts` for Queue 0.1.0. Use only one publication path for each version.
5. Dispatch **Publish Core package** on main with the exact version. A read-only job builds and tests the tarball. The publish job uses OIDC only for npm. When the registry already has that version, the job compares integrity and refuses different bytes.
6. A separate contents-write job downloads the original artifact, checks the public npm bytes, creates the package tag and GitHub release at the workflow SHA, and compares the uploaded file. The final job installs the public archive in isolation and tests both exports where applicable. On failure, rerun failed jobs for the same SHA while the original artifact is available. Never move a tag or overwrite a mismatched release. If an initial publish was done interactively, use the same release commit and verify an identical tarball before dispatch.
7. For a read-only recheck, dispatch **Verify published Core package** with the exact version, including for historical releases. The smoke script must support the requested version.
8. The website checks for verified Core releases twice an hour. Review the dependency, lockfile, release timestamp and examples in the proposed update. If organization policy blocks automatic PR creation, follow the compare link in the website job summary. After deployment, check the website production workflow and run `node .github/check-package-docs.mjs --live`.

After npm accepts a publish, registry metadata and the archive can become
available at different times. Release and verification retry each HTTP 404
up to 60 times with a ten-second pause. If either read still fails, check
availability before retrying failed jobs on the same run. An integrity or
byte mismatch requires investigation.

## First release checklist

- Reserve a unique code and accent in AKARI Elements. Match the mark at 16 and 32 px across the brand catalog, website favicon, Core icon and banner.
- Add a root catalog entry, package README, changelog, license, typed example, smoke test and strict file allowlist. Register the package in both workflows, the release script and the size report. Run `node scripts/launch-check.mjs`.
- Prepare the guide and demo alongside the library. Keep an executable example shared with the README. Test both themes, keyboard input, failure behavior and reduced motion. Verify the guide against the exact npm release before deployment.
- Keep JS, declaration and README budgets separate. The CI size table compares raw sizes and compressed package size with npm. A documentation edit must not consume the JS budget. For a brand-new package add a baseline after publication.
