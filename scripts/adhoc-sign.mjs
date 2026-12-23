import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export default function adhocSign({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'darwin') return;
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', join(appOutDir, `${packager.appInfo.productFilename}.app`)], { stdio: 'inherit' });
}
