import { info } from '@actions/core';
import { execFileSync } from 'node:child_process';
import { existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import {
  addExistingPaths,
  assertLinux,
  compilerEnvironment,
  exportCompilerEnvironment,
  exportEnv,
  exportProcessEnvironment,
  getCondaPrefix,
  installCondaPackages,
  setLinuxUlimits,
  showCondaEnvironment,
  verifyCommands,
} from './common.js';

// Conda's driver looks under <arch>-conda-linux-gnu, while the runtime
// ships intrinsic modules under <arch>-unknown-linux-gnu.
function configureIntrinsicModules(prefix) {
  const flang = join(prefix, 'bin', 'flang');
  const query = (flag) => execFileSync(flang, [flag], { encoding: 'utf8' }).trim();
  const modules = join(query('-print-resource-dir'), 'finclude', 'flang');
  if (!existsSync(modules)) return;

  const target = query('-print-target-triple');
  const packaged = target.replace('-conda-', '-unknown-');
  const destination = join(modules, target);
  if (existsSync(destination) || !existsSync(join(modules, packaged, 'iso_fortran_env.mod'))) return;

  symlinkSync(packaged, destination, 'dir');
}

export async function setup(version = '') {
  assertLinux();

  const packages = [
    version ? `flang=${version}` : 'flang',
    version ? `clangxx=${version}` : 'clangxx',
    'libflang-rt',
  ];
  if (process.arch === 'x64') packages.push('flang-rt_linux-64');
  await installCondaPackages(packages);
  await showCondaEnvironment();

  const prefix = await getCondaPrefix();
  await addExistingPaths([join(prefix, 'bin')]);

  const ldLibraryPath = [
    join(prefix, 'lib'),
    process.env.LD_LIBRARY_PATH || '',
  ]
    .filter(Boolean)
    .join(':');
  exportEnv('LD_LIBRARY_PATH', ldLibraryPath);
  info(`Set LD_LIBRARY_PATH → ${ldLibraryPath}`);
  configureIntrinsicModules(prefix);

  await verifyCommands([
    { command: 'flang', args: ['--version'] },
    { command: 'clang', args: ['--version'] },
    { command: 'clang++', args: ['--version'] },
  ]);
  await exportCompilerEnvironment(
    compilerEnvironment('flang', 'clang', 'clang++', {
      LD_LIBRARY_PATH: ldLibraryPath,
    })
  );
  await setLinuxUlimits();
  await exportProcessEnvironment();

  info('✅ compiler setup complete');
}
