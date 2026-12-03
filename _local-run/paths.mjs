import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function resolvePaths({source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),env=process.env,read=fs.readFileSync,exists=fs.existsSync}={}){
 source=path.resolve(env.PAPERCLIP_ROOT||source);
 const configFile=env.PAPERCLIP_DESKTOP_CONFIG||path.join(source,'paperclip.local.json');
 const rootSettings=exists(configFile)?JSON.parse(read(configFile,'utf8')):{};
 if(!rootSettings||typeof rootSettings!=='object'||Array.isArray(rootSettings))throw Error('桌面配置必须是JSON对象');
 const absolute=(value,fallback)=>{if(value!==undefined&&(typeof value!=='string'||!value.trim()))throw Error('配置路径必须是非空字符串');return path.resolve(source,value??fallback);};
 const data=absolute(env.PAPERCLIP_DATA_ROOT||rootSettings.dataDir,path.join(path.dirname(source),path.basename(source)+'-data'));
 const rel=path.relative(source,data);
 if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('运行数据必须位于软件目录之外');
 const instanceConfigFile=path.join(data,'desktop.local.json');
 const instanceSettings=exists(instanceConfigFile)?JSON.parse(read(instanceConfigFile,'utf8')):{};
 if(!instanceSettings||typeof instanceSettings!=='object'||Array.isArray(instanceSettings))throw Error('实例桌面配置必须是JSON对象');
 const settings={...instanceSettings,...rootSettings};
 const number=(value,fallback)=>{const n=Number(value??fallback);if(!Number.isInteger(n)||n<1024||n>65535)throw Error('端口必须在1024至65535之间');return n;};
 const port=number(env.PAPERCLIP_DESKTOP_PORT||settings.port,3100),dbPort=number(settings.dbPort,54339);
 const codexHome=absolute(env.PAPERCLIP_CODEX_HOME||settings.codexHome,path.join(data,'runtime','codex'));
 const dshCli=settings.dshCli?absolute(settings.dshCli):path.join(env.APPDATA||path.join(os.homedir(),'AppData','Roaming'),'npm','node_modules','@deepseek-ai','dsh','lib','bin.js');
 return {source,data,codexHome,dshCli,ffmpeg:settings.ffmpegPath?absolute(settings.ffmpegPath):'ffmpeg',port,dbPort,url:`http://127.0.0.1:${port}`,configFile,instanceConfigFile};
}
export const local=resolvePaths();
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(local));
