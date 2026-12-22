# Deployment Conventions

- **Do NOT deploy to production unless specifically asked to!**
- Package dependencies MUST be updated to their latest versions, major versions included, before each deployment to production. In this case, all validation and tests must pass with the new updated packages before the deployment can proceed.
- For info about how to handle the package version, check the `.agents/AGENTS-versioning.md` file.

## Changelogs

If the project does not have a `CHANGELOG.md` file, you can stop here. Otherwise, make sure to add the new version with the relevant changes to the `CHANGELOG.md` file, following these rules:

- Add only changes that affect how the library / app / service is used; leave out trivial updates.
- Keep the same style as the existing changelog contents. A single line per relevant change.
- New features prefixed with `NEW! `
- Breaking changes prefixed with `BREAKING! `
- Deprecated features prefixed with `DEPRECATED! `
- All other changes can be added without a prefix.
