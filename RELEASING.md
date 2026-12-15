# Releasing a Core package

Each package has an independent version. A merge to main runs checks. Publishing requires a manual workflow dispatch.

| Package | Version command for the next patch | Example release tag |
| --- | --- | --- |
| @akariworks/queue | `npm run version:queue -- patch` | `queue@0.1.0` |
| @akariworks/single-flight | `npm run version:single-flight -- patch` | `single-flight@0.1.0` |

1. Select the package and stable version. For a first release use the prepared version. Otherwise choose the appropriate version increment and update that package's changelog.
2. Run `npm run setup` and `npm run check` with Node 24. Inspect the selected tarball in `artifacts/`. Both packages are tested in separate installations. Only the selected tarball is uploaded by the publish workflow.
3. Merge reviewed changes and check CI. Check the package name, version and npm access. Verify that the selected version has not already shipped. The website guide should be ready for the same version.
4. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) separately for each package using repository `akariworks-dev/core` and workflow `publish.yml`. Check the first-use deadline for a new configuration. Use npm 11.5.1 or later. If an initial release requires interactive publishing, use the reviewed tarball from the release commit with `npm publish ./artifacts/akariworks-queue-0.1.0.tgz --access public --ignore-scripts` for Queue 0.1.0. Use only one publication path for each version.
5. For trusted publishing, dispatch **Publish Core package** on main with the selected package and exact version. Only the publish job receives OIDC access. Compare npm's dist.integrity with the value logged for that filename.
6. Tag the exact workflow commit with `<package>@<version>`. Create a GitHub release from that tag and attach the verified tarball. Dispatch **Verify published Core package** for the same package while this version is latest. This compares GitHub and npm downloads byte for byte and exercises the installed exports.
7. Update the exact dependency and publication date on [the AKARI Works website](https://github.com/akariworks-dev/website). Verify the guide and run `node .github/check-package-docs.mjs --live` after deployment.
