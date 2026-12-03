import fs from 'node:fs';import {spawnSync} from 'node:child_process';
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));
// The desktop supervisor runs server/src with tsx; no server vendor copy or Rust build is needed for CLI/ACP agents.
if(pkg.name==='@paperclipai/server'){console.log('桌面服务使用已维护的 TypeScript 源码入口');process.exit(0);}
if(!pkg.scripts?.build)process.exit(0);
const script=pkg.name==='@paperclipai/paperclip-runner'&&process.env.PAPERCLIP_DESKTOP_NATIVE_RUNNER!=='1'?'build:typescript':'build';
const pnpm=process.env.PAPERCLIP_DESKTOP_PNPM_CLI||process.env.npm_execpath;if(!pnpm)throw Error('请通过 install-desktop.ps1 的 pnpm exec 调用构建入口');
const result=spawnSync(process.execPath,[pnpm,'run',script],{stdio:'inherit',cwd:process.cwd(),env:process.env});
if(result.error)throw result.error;process.exitCode=result.status??1;
