/** Optional same-host plugin snapshots. Identity and authorization stay with the plugin. */
export async function runtimePromptSources(config: Record<string, unknown>, env: Record<string, string | undefined>, fetcher = fetch): Promise<string> {
  const sources = config.runtimePromptSources;
  if (sources === undefined) return "";
  if (!Array.isArray(sources) || sources.length > 2) throw new Error("运行上下文来源配置无效");
  const chunks: string[] = [];
  for (const source of sources) {
    if (!source || typeof source !== "object" || typeof source.path !== "string" || !/^\/api\/plugins\/[a-z0-9.-]+\/api\/[a-z0-9/-]+$/.test(source.path)) throw new Error("运行上下文仅允许本机插件 API");
    if (!env.PAPERCLIP_API_URL || !env.PAPERCLIP_API_KEY || !env.PAPERCLIP_COMPANY_ID || !env.PAPERCLIP_RUN_ID) throw new Error("缺少运行上下文认证");
    const base = new URL(env.PAPERCLIP_API_URL);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error("运行上下文端点无效");
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
    if (!loopback || source.path.split('/').some((part: string) => part === '.' || part === '..')) throw new Error("运行上下文仅允许可信本机端点与插件路径");
    const url = new URL(source.path, base);
    if (url.origin !== base.origin || url.pathname !== source.path) throw new Error("运行上下文路径无效");
    url.searchParams.set("companyId", env.PAPERCLIP_COMPANY_ID); url.searchParams.set("snapshot", "1");
    const response = await fetcher(url, {headers:{authorization:`Bearer ${env.PAPERCLIP_API_KEY}`,"X-Paperclip-Run-Id":env.PAPERCLIP_RUN_ID},redirect:"error",signal:AbortSignal.timeout(5000)});
    if (!response.ok) throw new Error(`运行上下文加载失败 (${response.status})`);
    const reader = response.body?.getReader();if (!reader) throw new Error("运行上下文响应为空");
    let raw="",bytes=0;const decoder=new TextDecoder();
    try {while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>64000)throw new Error("运行上下文响应过大");raw+=decoder.decode(value,{stream:true});}}finally{await reader.cancel();}
    const value=JSON.parse(raw+decoder.decode());
    if(!value || typeof value !== 'object' || typeof value.snapshot!=="string"||value.snapshot.length>12000)throw new Error("运行上下文快照无效");
    chunks.push(value.snapshot);
  }
  return chunks.join("\n\n");
}
