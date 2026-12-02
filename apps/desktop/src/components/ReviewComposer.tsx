import { useEffect, useState } from 'react';
import type { Result } from '../../../../contracts/types';
import Icon from './Icon';
import './ReviewComposer.css';

interface Props {
  question: string;
  onQuestion: (value: string) => void;
  consent: boolean;
  onConsent: (value: boolean) => void;
  related: boolean;
  onRelated: (value: boolean) => void;
  modelLabel: string;
  busy: boolean;
  canCancel: boolean;
  result: Result | null;
  hasHistory: boolean;
  recoverable: boolean;
  onRestart: () => void;
  onReview: () => void;
  onCancel: () => void;
}

export default function ReviewComposer(props: Props) {
  const {
    question,
    onQuestion,
    consent,
    onConsent,
    related,
    onRelated,
    modelLabel,
    busy,
    canCancel,
    result,
    hasHistory,
    recoverable,
    onRestart,
    onReview,
    onCancel,
  } = props;
  const [optionsOpen, setOptionsOpen] = useState(true);
  useEffect(() => {
    if (result) setOptionsOpen(false);
  }, [result]);
  const showOptions = !consent || optionsOpen;
  return (
    <section className="review-composer" aria-label="审查输入">
      {(recoverable || hasHistory) && !busy && (
        <p className="recovery-note">
          进度和正文已保留，可继续处理；也可以
          <button disabled={!consent} onClick={onRestart}>
            重新审查
          </button>
          。
        </p>
      )}
      <div className="composer-editor">
        <label htmlFor="question">
          你的用途或关注点 <span>（可选）</span>
        </label>
        <textarea
          id="question"
          rows={2}
          value={question}
          disabled={busy}
          onChange={(e) => onQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.nativeEvent.isComposing &&
              (e.metaKey || e.ctrlKey) &&
              consent &&
              !busy
            ) {
              e.preventDefault();
              onReview();
            }
          }}
          placeholder={
            result?.question
              ? '补充相关情况，继续审查…'
              : hasHistory
                ? '继续提问，或补充你的使用情况…'
                : '例如：取消自动续费后，剩余会员还能用吗？'
          }
        />
        <div className="composer-actions">
          <button
            className="permission-toggle"
            aria-expanded={showOptions}
            aria-controls="review-permissions"
            onClick={() => setOptionsOpen(!showOptions)}
            title="查看发送对象与读取权限"
          >
            <Icon name="settings" size={14} />
            <span>{consent ? '发送与读取设置' : '发送前确认'}</span>
            <span className="permission-dot" data-enabled={consent} />
          </button>
          {busy ? (
            <button className="stop" disabled={!canCancel} onClick={onCancel}>
              停止任务
            </button>
          ) : (
            <button
              className="primary"
              disabled={!consent}
              onClick={onReview}
              title="⌘ / Ctrl + Enter"
            >
              {recoverable ? '恢复任务' : hasHistory ? '继续审查' : '开始审查'}
              <Icon name="arrow" size={15} />
            </button>
          )}
        </div>
      </div>
      {showOptions && (
        <div className="review-permissions" id="review-permissions">
          <p className="model-destination" title={modelLabel}>
            <span>发送至</span> {modelLabel}
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(e) => {
                setOptionsOpen(true);
                onConsent(e.target.checked);
              }}
            />
            同意将本次材料与问题发送给上述模型服务
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={related}
              disabled={busy}
              onChange={(e) => onRelated(e.target.checked)}
            />
            允许按需读取材料中的关联协议链接
          </label>
        </div>
      )}
      <p className="composer-note">仅提供提示和建议，由你决定是否接受。</p>
    </section>
  );
}
