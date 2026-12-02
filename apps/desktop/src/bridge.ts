import type { Settings } from '../../../contracts/types';

export const api = window.agreement;
export const defaults: Settings = {
  wire_api: 'chat',
  reasoning_effort: '',
  base_url: '',
  model: '',
  api_key: '',
  max_tokens: 4000,
  token_budget: 0,
  context_window: 128000,
};
export const request = (
  method: string,
  params: unknown = {},
  id: string = crypto.randomUUID(),
): Promise<any> => {
  if (!api)
    return Promise.reject(
      new Error('请通过桌面应用打开。浏览器预览仅展示界面，不连接本地文件和模型。'),
    );
  return api.request(id, method, params);
};
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
    : '操作失败，请重试。';
}
