# Configuration

Out of the box, release-git has sane defaults. See the [configuration options][1] to configure it.

Put only the options to override in a configuration file. Here is a list of file names where release-git looks for
configuration in the root of the project:

- `.release-git.json`
- `.release-git.ts`
- `.release-git.js` (or `.cjs`; export the configuration object: `module.exports = {}`)
- `.release-git.yaml` (or `.yml`)
- `.release-git.toml`
- `package.json` (in the `release-git` property)

Use `--config path/release-git.json` to use another configuration file location.

An example `.release-git.json`:

```json
{
  "$schema": "https://unpkg.com/release-git@20/schema/release-git.json",
  "git": {
    "commitMessage": "chore: release v${version}"
  },
  "github": {
    "release": true
  }
}
```

The configuration can also be stored in a `release-git` property in `package.json`:

```json
{
  "name": "my-package",
  "devDependencies": {
    "release-git": "*"
  },
  "release-git": {
    "github": {
      "release": true
    }
  }
}
```

Typescript config files are supported, providing typing hints to the config:

```ts
import type { Config } from 'release-git';

export default {
  git: {
    commit: true,
    tag: true,
    push: true
  },
  github: {
    release: true
  },
  npm: {
    publish: true
  }
} satisfies Config;
```

Or, use YAML in `.release-git.yml`:

```yaml
git:
  requireCleanWorkingDir: false
```

TOML is also supported in `.release-git.toml`:

```toml
[hooks]
"before:init" = "npm test"
```

## Configuration options

Release-git has [plenty of options][2]. See the following tables for plugin configuration options:

- [Git][3]
- [npm][4]
- [GitHub][5]
- [GitLab][6]

### Extend Configuration

You can extend a configuration from a remote source using the `extends` option. The following formats are supported:

- `github:owner/repo`: Get the config from the default branch (main) in the repo at Github.
- `github:owner/repo#tag`: Get the config from the specified tag in the repo at Github.
- `github:owner/repo:subdir#tag`: Get the config from the specified tag in the repo sub dir at Github.

And support other schema, either `gitlab:`, `bitbucket:`, or `https:`.

For example, to extend a configuration from a GitHub repository:

```json
{
  "$schema": "https://unpkg.com/release-git@20/schema/release-git.json",
  "extends": "github:release-git/release-git-configuration"
}
```

Get more information at [c12 documents][7].

## Setting options via CLI

Any option can also be set on the command-line, and will have highest priority. Example:

```bash
release-git minor --git.requireBranch=main --github.release
```

Unknown release-git options are rejected. Hook names and options for external plugins are accepted dynamically.

Boolean arguments can be negated by using the `no-` prefix:

```bash
release-git --no-npm.publish
```

Also plugin options can be set from the command line:

```bash
release-git --no-plugins.@release-git/keep-a-changelog.strictLatest
```

[1]: #configuration-options
[2]: ../config/release-git.json
[3]: ./git.md#configuration-options
[4]: ./npm.md#configuration-options
[5]: ./github-releases.md#configuration-options
[6]: ./gitlab-releases.md#configuration-options
[7]: https://github.com/unjs/c12?tab=readme-ov-file#extending-configuration
