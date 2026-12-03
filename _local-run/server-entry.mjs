import fs from 'node:fs';
import {startServer} from '../server/src/index.ts';
import path from 'node:path';
import {local} from './paths.mjs';
const stopPath=path.join(local.data,'server-stop.request');
if(fs.existsSync(stopPath))fs.unlinkSync(stopPath);
const instance=await startServer();
let stopping=false;
const timer=setInterval(async()=>{if(stopping||!fs.existsSync(stopPath))return;stopping=true;clearInterval(timer);await instance.shutdown('SIGTERM');process.exit(0);},500);
