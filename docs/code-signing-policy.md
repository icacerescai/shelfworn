# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

**Status: pending approval.** Shelfworn has applied to SignPath Foundation and nothing is signed yet: the installer you download today carries no signature, and Windows may warn you about it (choose **More info**, then **Run anyway**; the SHA-256 of each release is in its notes). When SignPath approves the project, the releases from then on are signed as described here, and this page and the notes of each release say so.

## Roles

| Role | Who |
| --- | --- |
| Authors (commit to the repository) | [icacerescai](https://github.com/icacerescai) |
| Reviewers (review every change from anyone else before it is merged) | [icacerescai](https://github.com/icacerescai) |
| Approvers (approve each signing request in SignPath) | [icacerescai](https://github.com/icacerescai) |

The same person holds the three roles. Everyone with a role uses multi-factor authentication on GitHub and on SignPath.

## What is signed

Only what this project builds, only from this repository's [GitHub Actions workflow](../.github/workflows/installer.yml) on GitHub-hosted runners, and only after the Approver approves the request:

- `Shelfworn.exe`, the program.
- `Shelfworn-Setup.exe`, the installer.

## What is not signed

The Electron and Chromium files that come with the program (`ffmpeg.dll`, `d3dcompiler_47.dll`, the rest of the DLLs, the `.pak` and other data files) and every other third-party library. They are not ours to sign; they keep the signature they come with, or none. [All of them and their licences](licences.md).

## Privacy

[Privacy policy](privacy.md): what Shelfworn sends over the network, to whom, and how to switch it off.
