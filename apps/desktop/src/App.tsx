import { useEffect, useRef, useState } from 'react';
import type { Citation, Result, ShellAction, Source } from '../../../contracts/types';
import { api, request, errorMessage } from './bridge';
import SettingsPanel from './components/SettingsPanel';
import Capture from './components/CaptureWindow';
import ReviewResults from './components/ReviewResults';
import SourcePreview from './components/SourcePreview';
import { reportMarkdown } from './report';
import MaterialPanel from './components/MaterialPanel';
import ReviewPreview from './components/ReviewPreview';
import Icon from './components/Icon';
import './floating.css';

export default function App() {
  const [sources, setSources] = useState<Source[]>([]);
  const [selected, setSelected] = useState('');
  const [question, setQuestion] = useState('');
  const [consent, setConsent] = useState(false);
  const [related, setRelated] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [modelLabel, setModelLabel] = useState('未配置模型');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [highlight, setHighlight] = useState<Citation | null>(null);
  const [conversation, setConversation] = useState<string[]>([]);
  const [tokens, setTokens] = useState(0);
  const [shellAction, setShellAction] = useState<ShellAction | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [inputVisible, setInputVisible] = useState(false);
  const task = useRef<string | null>(null);
  const currentSource = sources.find((s) => s.id === selected);
  const refreshSettings = () =>
    api
      ?.getSettings()
      .then((s) =>
        setModelLabel(s.model ? `${s.model} · ${new URL(s.base_url).host}` : '未配置模型'),
      )
      .catch((e) => setError(errorMessage(e)));

  useEffect(() => {
    refreshSettings();
    const off = api?.onEvent((event) => {
      if (event.event === 'engine_closed') {
        setError('本地处理服务已退出。请重新打开应用；当前会话不会自动保存。');
        return;
      }
      if (event.request_id !== task.current) return;
      if (event.event === 'progress') setProgress(event.data.message);
      if (event.event === 'usage') setTokens(event.data.tokens);
      if (event.event === 'source')
        setSources((old) => [...old.filter((s) => s.id !== event.data.id), event.data]);
    });
    const offAction = api?.shell?.onAction((action) => {
      if (action === 'settings') setSettingsOpen(true);
      else if (action === 'preview') setInputVisible(false);
      else {
        setInputVisible(true);
        setShellAction(action);
      }
    });
    const offState = api?.shell?.onState((state) => {
      setExpanded(state.expanded);
    });
    request('ping').catch((e) => setError(errorMessage(e)));
    return () => {
      off?.();
      offAction?.();
      offState?.();
    };
  }, []);
  useEffect(() => {
    api?.shell?.status(busy ? 'busy' : error ? 'error' : result ? 'ready' : 'idle');
  }, [busy, error, result]);
  useEffect(() => {
    const hide = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !captureOpen && !settingsOpen) api?.shell?.hide();
    };
    window.addEventListener('keydown', hide);
    return () => window.removeEventListener('keydown', hide);
  }, [captureOpen, settingsOpen]);
  useEffect(() => {
    if (highlight && expanded)
      document
        .getElementById(`block-${highlight.block_id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlight, selected, expanded]);

  function addSource(source: Source) {
    setSources((old) => [...old.filter((s) => s.id !== source.id), source]);
    setSelected(source.id);
    setResult(null);
    setHighlight(null);
    setConsent(false);
    setInputVisible(false);
  }
  async function perform(action: () => Promise<void>, label: string) {
    setBusy(true);
    setError('');
    setProgress(label);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setProgress('');
    }
  }
  async function importMaterials(load: (id: string) => Promise<Source[]>, label: string) {
    const id = crypto.randomUUID();
    task.current = id;
    let success = false;
    await perform(async () => {
      (await load(id)).forEach(addSource);
      success = true;
    }, label);
    task.current = null;
    return success;
  }
  async function addInput(mode: 'text' | 'url', input: string) {
    return importMaterials(
      async (id) => [
        await request(
          mode === 'text' ? 'add_text' : 'add_url',
          mode === 'text' ? { text: input } : { url: input.trim() },
          id,
        ),
      ],
      '正在读取材料',
    );
  }
  async function addFiles(files?: File[]) {
    await importMaterials(async (id) => {
      if (!api) throw new Error('请在桌面应用中选择文件。');
      if (!files) {
        const source = await api.pickFile(id);
        return source ? [source] : [];
      }
      if (files.length > 12) throw new Error('每次最多添加 12 个文件。');
      // Show each successful file immediately; a later failure does not hide prior imports.
      for (const file of files) addSource(await api.importDroppedFile(file, id));
      return [];
    }, '正在读取文件');
  }
  async function removeSource(id: string) {
    await perform(async () => {
      await request('remove_source', { source_id: id });
      setSources((old) => old.filter((s) => s.id !== id));
      setResult(null);
      setConversation([]);
      if (selected === id) setSelected('');
    }, '移除材料');
  }
  async function review() {
    setInputVisible(false);
    const id = crypto.randomUUID();
    task.current = id;
    setTokens(0);
    setResult(null);
    const submitted = question.trim();
    await perform(async () => {
      const value: Result = await request(
        'review',
        { question: submitted, consent, allow_related: related },
        id,
      );
      setResult(value);
      setConversation((old) => [...old, submitted || '审查已提交的协议']);
      setQuestion('');
    }, '正在准备审查');
    task.current = null;
  }
  function showCitation(c: Citation) {
    setSelected(c.source_id);
    setHighlight(c);
    expand(true);
  }
  function expand(value: boolean) {
    setExpanded(value);
    api?.shell?.expand(value);
  }
  function inputAction(action: ShellAction) {
    if (busy) return;
    setInputVisible(true);
    setShellAction(action);
  }

  return (
    <div
      className={`app-shell floating-panel ${expanded ? 'expanded' : 'compact'} ${inputVisible ? 'show-input' : ''} ${result ? 'has-result' : ''}`}
    >
      <header>
        <div className="brand">
          <img
            className="brand-mark"
            src={new URL('../assets/brand.svg', import.meta.url).href}
            alt=""
            draggable={false}
          />
          <h1>协议审查</h1>
        </div>
        <div className="header-actions">
          <button
            aria-label="模型设置"
            title="模型设置"
            disabled={busy}
            onClick={() => setSettingsOpen(true)}
          >
            <Icon name="settings" size={17} />
          </button>
          <button
            aria-label="清空会话"
            title="清空会话"
            disabled={busy || !sources.length}
            onClick={() =>
              perform(async () => {
                await request('clear');
                setSources([]);
                setResult(null);
                setConversation([]);
                setConsent(false);
                setSelected('');
              }, '清理会话')
            }
          >
            <Icon name="trash" size={17} />
          </button>
          <button
            className="panel-control"
            aria-label={expanded ? '收起' : '展开'}
            title={expanded ? '收起' : '展开'}
            onClick={() => expand(!expanded)}
          >
            <Icon name={expanded ? 'collapse' : 'expand'} size={17} />
          </button>
          <button
            className="panel-control"
            aria-label="隐藏"
            title="隐藏（Esc）"
            onClick={() => api?.shell?.hide()}
          >
            <Icon name="close" size={17} />
          </button>
        </div>
      </header>
      <div className="floating-toolbar">
        <span className="toolbar-label">添加</span>
        <button disabled={busy} onClick={() => inputAction('file')}>
          <Icon name="file" size={15} />
          文件
        </button>
        <button disabled={busy} onClick={() => inputAction('url')}>
          <Icon name="url" size={15} />
          链接
        </button>
        <button disabled={busy} onClick={() => inputAction('text')}>
          <Icon name="text" size={15} />
          文本
        </button>
        <button disabled={busy} onClick={() => inputAction('capture')}>
          <Icon name="capture" size={15} />
          窗口
        </button>
      </div>
      {!api && (
        <div className="banner">
          当前为浏览器界面预览。请运行桌面应用以使用文件、窗口与模型功能。
        </div>
      )}
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')}>关闭</button>
        </div>
      )}
      <main>
        {!expanded && inputVisible && (
          <div className="input-back">
            <button onClick={() => setInputVisible(false)}>返回审查</button>
          </div>
        )}
        <MaterialPanel
          sources={sources}
          selected={selected}
          busy={busy}
          onText={addInput}
          onFiles={addFiles}
          onPdf={(pages) =>
            importMaterials(async (id) => {
              if (!api) throw new Error('请在桌面应用中选择文件。');
              return api.pickPdfPages(pages, id);
            }, '正在转换所选 PDF 页面')
          }
          onCapture={() => setCaptureOpen(true)}
          onSelect={(id) => {
            setSelected(id);
            setHighlight(null);
            expand(true);
          }}
          onRemove={removeSource}
          action={shellAction}
          onActionHandled={() => setShellAction(null)}
        />

        <section className="workspace">
          {sources.length > 0 && (
            <div className="compact-materials">
              <div className="material-heading">
                <span className="document-kicker">本次材料 · {sources.length} 份</span>
                <h2 title={sources[sources.length - 1].title}>
                  {sources[sources.length - 1].title}
                </h2>
              </div>
              {!expanded && (
                <button onClick={() => setInputVisible(!inputVisible)}>
                  {inputVisible ? '返回审查' : '管理材料'}
                </button>
              )}
            </div>
          )}
          {!result && !busy && (
            <div className="review-heading">
              <span className="document-kicker">协议审查</span>
              <h2>{sources.length ? '准备好后，开始审查。' : '从一份协议开始。'}</h2>
              <p>
                {sources.length
                  ? '可以先写下关注的问题，也可以直接审查。'
                  : '添加文件、链接、文字，或捕捉正在查看的窗口。'}
              </p>
            </div>
          )}
          {(result || busy) &&
            (!expanded ? (
              <ReviewPreview result={result} busy={busy} onExpand={() => expand(true)} />
            ) : (
              <ReviewResults
                result={result}
                busy={busy}
                conversation={conversation}
                onCitation={showCitation}
                onExport={() =>
                  api
                    ?.exportReport(reportMarkdown(result, sources, modelLabel))
                    .catch((e) => setError(errorMessage(e)))
                }
              />
            ))}
          <div className="question-box">
            <label htmlFor="question">
              你的用途或关注点 <span className="muted">（可选）</span>
            </label>
            <textarea
              id="question"
              rows={2}
              value={question}
              disabled={busy}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                result?.question
                  ? '补充相关情况，继续审查…'
                  : '例如：取消自动续费后，剩余会员还能用吗？'
              }
            />
            <div className="service-destination" title={modelLabel}>
              <span>发送至</span>
              <span>{modelLabel}</span>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                onChange={(e) => setConsent(e.target.checked)}
              />
              同意将本次材料与问题发送给上述模型服务
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={related}
                disabled={busy}
                onChange={(e) => setRelated(e.target.checked)}
              />
              允许按需读取材料中的关联协议链接
            </label>
            <div className="section-head">
              <span className="small muted">
                {busy ? progress : '仅提供提示和建议，由你决定是否接受。'}
              </span>
              {busy ? (
                <button
                  className="stop"
                  disabled={!task.current}
                  onClick={() =>
                    request('cancel', { request_id: task.current }).catch((e) =>
                      setError(errorMessage(e)),
                    )
                  }
                >
                  停止任务
                </button>
              ) : (
                <button className="primary" disabled={!sources.length || !consent} onClick={review}>
                  {conversation.length ? '继续审查' : '开始审查'}
                  <Icon name="arrow" size={16} />
                </button>
              )}
            </div>
            {busy && (
              <div className="activity" role="status">
                <span />{' '}
                {tokens ? `本轮累计 ${tokens.toLocaleString()} tokens` : '正在处理，可随时停止'}
              </div>
            )}
          </div>
        </section>

        <SourcePreview currentSource={currentSource} highlight={highlight} />
      </main>
      {settingsOpen && (
        <SettingsPanel
          close={() => setSettingsOpen(false)}
          saved={() => {
            setConsent(false);
            refreshSettings();
          }}
        />
      )}
      {captureOpen && <Capture close={() => setCaptureOpen(false)} submitted={addSource} />}
    </div>
  );
}
