const original=globalThis.fetch;
const suffixes=['bilibili.com','hdslb.com','bilivideo.com','bilivideo.cn'];
globalThis.fetch=(input,options={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const method=String(options.method??input?.method??'GET').toUpperCase();
 if(method!=='GET'||!['https:','http:'].includes(url.protocol)||url.username||url.password||url.port&&!['80','443'].includes(url.port)||!suffixes.some(h=>url.hostname===h||url.hostname.endsWith('.'+h)))throw Error('B站只读网络边界拒绝此请求');
 if(url.hostname==='passport.bilibili.com')throw Error('采集工具不能调用登录或账号管理接口');
 return original(input,{...options,redirect:'error',signal:options.signal??AbortSignal.timeout(20000)});
};
