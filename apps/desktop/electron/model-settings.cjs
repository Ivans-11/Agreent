function validateSettings(value) {
  if (
    !value ||
    typeof value.base_url !== 'string' ||
    typeof value.model !== 'string' ||
    typeof value.api_key !== 'string'
  )
    throw new Error('模型配置格式不正确');
  let url;
  try {
    url = new URL(value.base_url);
  } catch {
    throw new Error('请输入完整 API 基础地址，例如 https://服务地址/v1');
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['https:', 'http:'].includes(url.protocol)
  )
    throw new Error('模型地址格式不正确');
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw new Error('远程模型服务必须使用 HTTPS');
  if (!value.model.trim() || value.model.length > 200 || value.api_key.length > 2000)
    throw new Error('请输入有效的模型名称和密钥');
  const wireApi = value.wire_api ?? 'chat';
  const effort = value.reasoning_effort ?? '';
  const contextWindow = value.context_window ?? 128000;
  if (!['chat', 'responses'].includes(wireApi) || !['', 'low', 'medium', 'high'].includes(effort))
    throw new Error('接口类型或推理强度无效');
  if (
    !Number.isInteger(value.max_tokens) ||
    value.max_tokens < 512 ||
    value.max_tokens > 8000 ||
    !Number.isInteger(value.token_budget) ||
    value.token_budget < 0 ||
    value.token_budget > 200000
  )
    throw new Error('用量限制超出支持范围');
  if (
    !Number.isSafeInteger(contextWindow) ||
    contextWindow < 8192 ||
    contextWindow <= value.max_tokens
  )
    throw new Error('上下文容量须至少为 8192 token，并大于单次输出上限');
  return {
    base_url: value.base_url.trim().replace(/\/$/, ''),
    model: value.model.trim(),
    api_key: value.api_key,
    max_tokens: value.max_tokens,
    token_budget: value.token_budget,
    context_window: contextWindow,
    wire_api: wireApi,
    reasoning_effort: effort,
  };
}

module.exports = { validateSettings };
