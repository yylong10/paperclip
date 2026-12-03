export function assertSafeReply(text){
 if(/(?:SESSDATA\s*=|bili_jct\s*=|Bearer\s+\S{8,}|\bsk-[a-z0-9_-]{12,}|-----BEGIN[^\n]*PRIVATE KEY|(?:api[_-]?key|password|token|cookie)\s*[:=]\s*["']?\S{8,}|\b[A-Z]:[\\/](?:Users|Project|ProgramData)\b|\/(?:home|root|Users)\/)/i.test(text))throw Error('回复包含疑似凭据或本机路径，已阻止外发，请人工核查');
}
