import type { PluginOption, UserConfig } from 'vite';
import platformConfig from '../../platform/vite.config';

/**
 * Lean production build of the platform UI for integration tests.
 *
 * Same app code, plugins, and chunking as `platform/vite.config.ts`, minus work
 * only a deployment needs: gzip copies of every asset, source maps, and the
 * compressed-size report. Run from `platform/` (the Monaco plugin resolves
 * workers from the cwd): `npm run -w @ansible/playwright integration:build`.
 */
const deploymentOnlyPlugins = new Set(['vite:compression']);

function isDeploymentOnly(plugin: PluginOption) {
  return (
    !!plugin &&
    typeof plugin === 'object' &&
    'name' in plugin &&
    deploymentOnlyPlugins.has(plugin.name)
  );
}

const base = platformConfig as UserConfig;

const config: UserConfig = {
  ...base,
  plugins: (base.plugins ?? []).flat().filter((plugin) => !isDeploymentOnly(plugin)),
  build: {
    ...base.build,
    sourcemap: false,
    reportCompressedSize: false,
  },
};

export default config;
