# Releasing SingleFlight

Versions belong to individual packages. The root is private. A release of SingleFlight uses a tag such as `single-flight@0.1.0`.

1. Run `npm run version:single-flight -- patch` from the root, replacing patch with the appropriate increment. Update the package changelog.
2. Run `npm run setup` and `npm run check`. Inspect the archive in `artifacts/`.
3. Merge the reviewed changes to main. Check the CI result.
4. Configure npm trusted publishing for `akariworks-dev/core` and `publish.yml` before using the workflow. From main, dispatch **Publish SingleFlight** with the exact stable version. The verification job packs the module and runs installed tests. Only the publish job receives OIDC access.
5. Verify the registry version and integrity against the workflow log. Tag the exact workflow commit with `single-flight@<version>` and create a GitHub release from that tag. Attach the verified tarball and dispatch **Verify published SingleFlight** to compare downloads from both channels.
6. Update the pinned dependency in [the AKARI Works website](https://github.com/akariworks-dev/website) and verify [the interactive guide](https://akariworks.dev/core/single-flight/).

The workflow runs on manual dispatch. A merge alone never publishes to npm. If npm requires the first version to be published interactively, run `npm publish ./artifacts/akariworks-single-flight-0.1.0.tgz --access public --ignore-scripts` from the checked release commit and verify its integrity before tagging.
