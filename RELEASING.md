# Releasing SingleFlight

Versions belong to individual packages. The root is private. A release of SingleFlight uses a tag such as `single-flight@0.1.0`.

1. Run `npm run version:single-flight -- patch` from the root, replacing patch with the appropriate increment. Update the package changelog and the version in the guide.
2. Run `npm run setup`, `npm run check` and `npm run site`. Inspect the archive in `artifacts/` and the HTML and module in `site/`.
3. Merge the reviewed changes to main. Check the CI result and deployed documentation.
4. Configure npm trusted publishing for `akariworks-dev/core` and `publish.yml` before using the workflow. From main, dispatch **Publish SingleFlight** with the exact stable version. The verification job packs the module and runs installed tests. Only the publish job receives OIDC access.
5. Verify the registry version and integrity against the workflow log. Tag the exact workflow commit with `single-flight@<version>` and create a GitHub release from that tag. Attach the verified tarball and dispatch **Verify published SingleFlight** to compare downloads from both channels.

The workflow runs on manual dispatch. A merge alone never publishes to npm. If npm requires the first version to be published interactively, run `npm publish ./artifacts/akariworks-single-flight-0.1.0.tgz --access public --ignore-scripts` from the checked release commit and verify its integrity before tagging.
