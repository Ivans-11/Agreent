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
      .then((settings) => setValue({ ...defaults, ...settings }))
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
            接口类型
            <select
              value={value.wire_api}
              onChange={(e) =>
                setValue({ ...value, wire_api: e.target.value as typeof value.wire_api })
              }
            >
              <option value="chat">Chat Completions</option>
              <option value="responses">Responses（Codex 使用的接口）</option>
            </select>
          </label>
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
              推理强度
              <select
                value={value.reasoning_effort}
                onChange={(e) =>
                  setValue({
                    ...value,
                    reasoning_effort: e.target.value as typeof value.reasoning_effort,
                  })
                }
              >
                <option value="">服务默认</option>
                <option value="low">低（low）</option>
                <option value="medium">中（medium）</option>
                <option value="high">高（high）</option>
              </select>
            </label>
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
          </div>
          <label>
            模型上下文容量（token）
            <input
              required
              type="number"
              min={8192}
              step={1}
              value={value.context_window}
              onChange={(e) => setValue({ ...value, context_window: Number(e.target.value) })}
            />
          </label>
          <p className="small muted">
            请按服务商提供的模型容量填写。128000 是初始配置，不是自动检测值。
            接近容量时由模型整理工作摘要并继续，原材料与正文保留。用量按文本和图片估算，并结合服务返回的输入
            token 校准。
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={value.token_budget > 0}
              onChange={(e) => setValue({ ...value, token_budget: e.target.checked ? 60000 : 0 })}
            />
            限制每轮累计用量
          </label>
          {value.token_budget > 0 && (
            <label>
              累计 token 上限
              <input
                type="number"
                min={8000}
                max={200000}
                value={value.token_budget}
                onChange={(e) => setValue({ ...value, token_budget: Number(e.target.value) })}
              />
            </label>
          )}
          <p className="small muted">
            默认不限制累计用量和调用次数，可随时停止任务。开启用量限制后，在请求返回时检查，可能被最后一次请求超出；费用按服务商实际计费。密钥仅在系统安全存储可用时加密保存。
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
