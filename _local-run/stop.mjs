import fs from 'node:fs';import path from 'node:path';import {local} from './paths.mjs';
if(fs.existsSync(path.join(local.data,'run.json')))fs.writeFileSync(path.join(local.data,'stop.request'),'stop');
else console.log('Paperclip 没有运行记录。');
