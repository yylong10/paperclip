import fs from 'node:fs';import path from 'node:path';import {local} from '../_local-run/paths.mjs';
const required=['pnpm-lock.yaml','server/node_modules/tsx/dist/cli.mjs','packages/shared/dist/index.js','packages/db/dist/index.js','packages/adapter-utils/dist/index.js','packages/plugins/sdk/dist/index.js','ui/dist/index.html','_local-run/server-entry.mjs'];
const missing=required.filter(p=>!fs.existsSync(path.join(local.source,p)));
console.log(JSON.stringify({source:local.source,data:local.data,missing,accountCopied:false,projectRequired:false},null,2));
if(missing.length)process.exitCode=1;
