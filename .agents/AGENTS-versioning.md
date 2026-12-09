# Versioning Conventions

- Packages should have their version updated with each PR or deployment. If the version was not changed compared to the latest of the master branch, confirm with the user if you should auto-update before starting a new deployment. This doesn't apply when the build calculates the version automatically (see Mobile and Desktop Apps).
- Do NOT generate a new Git tag when updating the version, unless the new version is meant to be deployed to production! For example the `npm version` command should be called with the `--no-git-tag-version` parameter by default.

### Semantic Versioning 2.0.0

This format should be used mostly by libraries and tools.

- Version format: `<major>.<minor>.<patch>`
- Updates to the major version MUST be manually approved by the user
- Updates to the minor version can be automatically increased with each new release, if there are meaningful changes.
- Updates to the patch version are mandatory with each PR if neither the major nor minor versions have changed.

### Web Apps and Services

This format should be used by apps and services.

- Version format: `<year2digits>.<weekOfYear><weekDay>.<hour><minute>`, where the last part is the number `hour * 100 + minute` (09:05 → `905`, 00:07 → `7`). It must never have a leading zero (`0905`, `007`), which semver and npm reject.
- Use the ISO week (`%V`) with the ISO week-based year (`%g`), not the calendar year (`%y`). Otherwise the days around New Year that belong to ISO week 52/53 or week 1 make the version go backwards (e.g. 2027-01-01 would give `27.535`, then 2027-01-04 gives `27.11`).
- Sample shell command to generate the version: `date '+%g %V %u %H %M' | awk '{print $1"."($2+0)$3"."($4*100+$5)}'`

For example to update a Node package using NPM:

```
npm version $(date '+%g %V %u %H %M' | awk '{print $1"."($2+0)$3"."($4*100+$5)}') --force --allow-same-version --no-git-tag-version
```

In a Makefile, escape each `$` as `$$`:

```
VERSION := $(shell date '+%g %V %u %H %M' | awk '{print $$1"."($$2+0)$$3"."($$4*100+$$5)}')
```

### Mobile and Desktop Apps

- Version format: `<major>.<year2digits>.<weekOfYear><weekDay>`, using the ISO week and ISO week-based year, same as above. Sample shell command: `date '+<major>.%g.%-V%u'`
- Updates to the major version MUST be manually approved by the user.
- When the build calculates the version (e.g. in Android's Gradle build), it uses the date of the HEAD commit, not the build date, so rebuilding a commit gives the same version. Do not edit the generated version by hand in PRs.
- Android's `versionCode`, and iOS/macOS `CFBundleVersion`, should be the number of commits on master's main line (`git rev-list --count --first-parent HEAD`). Only change it manually if the build doesn't calculate it automatically.
