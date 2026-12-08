// 맥: 개발자 인증서 없이 "임시 서명"을 다시 해서 앱 이름(io.github.dormbar)으로 권한이 붙게 함
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function adhocSign(ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '-s', '-', '--identifier', 'io.github.dormbar', app], { stdio: 'inherit' });
};
