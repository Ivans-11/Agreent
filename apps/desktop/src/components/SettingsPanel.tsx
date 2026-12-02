import React, { useEffect, useState } from 'react';
import type { Settings } from '../../../../contracts/types';
import { api, defaults, errorMessage } from '../bridge';

export default function SettingsPanel({ close, saved }: { close: () => void; saved: () => void }) {
  const [value, setValue] = useState(defaults);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      ?.getSettings()
      .then(setValue)
      .catch((e) => setMessage(errorMessage(e)));
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (!api) throw new Error('请在桌面应用中配置模型。');
      const result = await api.saveSettings(value);
      saved();
      setMessage(
        result.persisted
          ? '配置已保存。开始审查时将连接该服务。'
          : '配置已生效。系统安全存储不可用，密钥仅在本次运行保留。',
      );
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="section-head">
          <h2 id="settings-title">模型连接</h2>
          <button onClick={close} aria-label="关闭">
            ×
          </button>
        </div>
        <p className="muted">
          使用支持工具调用的 OpenAI
          兼容接口。窗口文字与控件操作可用文字模型；查看图片或重新截图还需要视觉能力。未配置模型时仍可添加、预览材料。
        </p>
        <form onSubmit={save}>
          <label>
            API 基础地址
            <input
              required
              placeholder="https://你的模型服务/v1"
              value={value.base_url}
              onChange={(e) => setValue({ ...value, base_url: e.target.value })}
            />
          </label>
          <label>
            模型名称
            <input
              required
              placeholder="服务商提供的模型 ID"
              value={value.model}
              onChange={(e) => setValue({ ...value, model: e.target.value })}
            />
          </label>
          <label>
            API 密钥
            <input
              type="password"
              autoComplete="off"
              placeholder={value.has_key ? '已保存，留空保留原密钥' : '本机免密服务可留空'}
              value={value.api_key}
              onChange={(e) => setValue({ ...value, api_key: e.target.value })}
            />
          </label>
          <div className="form-grid">
            <label>
              单次输出上限
              <input
                type="number"
                min={512}
                max={8000}
                value={value.max_tokens}
                onChange={(e) => setValue({ ...value, max_tokens: Number(e.target.value) })}
              />
            </label>
            <label>
              每轮累计用量上限
              <input
                type="number"
                min={8000}
                max={200000}
                value={value.token_budget}
                onChange={(e) => setValue({ ...value, token_budget: Number(e.target.value) })}
              />
            </label>
          </div>
          <p className="small muted">
            用量单位为
            token。一次请求可能越过累计上限，此后停止调用；费用按服务商实际计费。密钥仅在系统安全存储可用时加密保存。
          </p>
          {message && (
            <p role="status" className="notice">
              {message}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? '保存中…' : '保存配置'}
          </button>
        </form>
      </section>
    </div>
  );
}
