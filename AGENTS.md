# Porokh

## Release retention

- Every successful push-to-main build publishes a GitHub Release in this repo (tag `v<pkg-version>-r<commit-count>`, created by the "Publish GitHub Release" step in `.github/workflows/build-apk.yml`).
- Only the latest 10 GitHub Releases are kept. All older releases are deleted automatically, including their tags, by the "Prune old GitHub Releases" step in the same workflow.
- Do not manually create releases or tags outside this scheme without noting they will be pruned once older than the latest 10.
- This repo (porokh) is private; porokh-ota stays public and untouched.
- OTA_AUTO_PUBLISH remains unset/off; OTA publishing is manual via `workflow_dispatch`.
