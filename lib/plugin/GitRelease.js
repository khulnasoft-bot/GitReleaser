import { glob } from 'tinyglobby';
import { pick, readJSON, format, castArray } from '../util.js';
import GitBase from './GitBase.js';

const defaultConfig = readJSON(new URL('../../config/release-git.json', import.meta.url));

class GitRelease extends GitBase {
  static isEnabled(options) {
    return options.release;
  }

  getInitialOptions(options) {
    const baseOptions = super.getInitialOptions(...arguments);
    const git = options.git || defaultConfig.git;
    const gitOptions = pick(git, [
      'tagExclude',
      'tagName',
      'tagMatch',
      'getLatestTagFromAllRefs',
      'pushRepo',
      'changelog',
      'commit'
    ]);

    return Object.assign({}, gitOptions, baseOptions);
  }

  get token() {
    const { tokenRef } = this.options;
    return process.env[tokenRef] || null;
  }

  getReleaseName() {
    return format(this.options.releaseName, this.config.getContext());
  }

  getAssetPatterns() {
    const { assets } = this.options;
    const context = this.config.getContext();
    return castArray(assets).map(pattern => format(pattern, context));
  }

  async findAssetFiles(label, patterns) {
    const { assets } = this.options;
    const files = await glob(patterns);
    if (!files.length) {
      this.log.warn(`${label}: did not find "${assets}" relative to ${process.cwd()}`);
    }
    return files;
  }

  async beforeRelease() {
    const { releaseNotes: script } = this.options;
    const { changelog } = this.config.getContext();
    const releaseNotes =
      typeof script === 'function' || typeof script === 'string' ? await this.processReleaseNotes(script) : changelog;
    this.setContext({ releaseNotes });
    if (releaseNotes !== changelog) {
      this.log.preview({ title: 'release notes', text: releaseNotes });
    }
  }

  async processReleaseNotes(script) {
    if (typeof script === 'function') {
      const ctx = Object.assign({}, this.config.getContext(), { [this.namespace]: this.getContext() });
      return script(ctx);
    }

    if (typeof script === 'string') {
      return this.exec(script);
    }
  }

  afterRelease() {
    const { isReleased, releaseUrl, discussionUrl } = this.getContext();
    if (isReleased) {
      this.log.log(`🔗 ${releaseUrl}`);
    }
    if (discussionUrl) {
      this.log.log(`🔗 ${discussionUrl}`);
    }
  }
}

export default GitRelease;
