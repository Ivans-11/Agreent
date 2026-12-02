import { useEffect, useRef, useState } from 'react';
import type {
  Citation,
  OrganizedDocument,
  Result,
  ShellAction,
  Source,
} from '../../../contracts/types';
import { api, request, errorMessage } from './bridge';
import SettingsPanel from './components/SettingsPanel';
import Capture from './components/CaptureWindow';
import ReviewResults from './components/ReviewResults';
import DocumentReader from './components/DocumentReader';
import { reportMarkdown } from './report';
import MaterialPanel from './components/MaterialPanel';
import ReviewPreview from './components/ReviewPreview';
import Icon from './components/Icon';
import ToolRail from './components/ToolRail';
import ReviewComposer from './components/ReviewComposer';
import ReviewStart from './components/ReviewStart';
import './floating.css';

export default function App() {
  const [sources, setSources] = useState<Source[]>([]);
  const [documents, setDocuments] = useState<OrganizedDocument[]>([]);
  const [showOriginal, setShowOriginal] = useState(false);
  const [selected, setSelected] = useState('');
  const [question, setQuestion] = useState('');
  const [consent, setConsent] = useState(false);
  const [related, setRelated] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [modelLabel, setModelLabel] = useState('未配置模型');
  const [modelConfigured, setModelConfigured] = useState(false);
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
      .then((s) => {
        setModelLabel(s.model ? `${s.model} · ${new URL(s.base_url).host}` : '未配置模型');
        setModelConfigured(!!s.model && !!s.base_url);
      })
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
      if (event.event === 'document')
        setDocuments((old) => [...old.filter((d) => d.id !== event.data.id), event.data]);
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
    if (highlight && expanded && showOriginal)
      document
        .getElementById(`block-${highlight.block_id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlight, selected, expanded, showOriginal]);

  function addSource(source: Source) {
    setSources((old) => [...old.filter((s) => s.id !== source.id), source]);
    setSelected(source.id);
    setResult(null);
    setDocuments([]);
    setShowOriginal(true);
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
      setDocuments([]);
      setConversation([]);
      if (selected === id) setSelected('');
    }, '移除材料');
  }
  async function review(options?: { question: string; consent: boolean; related: boolean }) {
    setInputVisible(false);
    const id = crypto.randomUUID();
    task.current = id;
    setTokens(0);
    setResult(null);
    setDocuments([]);
    setShowOriginal(false);
    const submitted = (options?.question ?? question).trim();
    setQuestion(submitted);
    await perform(async () => {
      const value: Result = await request(
        'review',
        {
          question: submitted,
          consent: options?.consent ?? consent,
          allow_related: options?.related ?? related,
        },
        id,
      );
      setResult(value);
      setDocuments(value.documents || []);
      setConversation((old) => [...old, submitted || '审查已提交的协议']);
      setQuestion('');
    }, '正在准备审查');
    task.current = null;
  }
  function showCitation(c: Citation) {
    setShowOriginal(true);
    setSelected(c.source_id);
    setHighlight(c);
    setInputVisible(false);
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

  const phaseLabel = busy
    ? '处理中'
    : error
      ? '处理出错'
      : result?.question
        ? '待补充'
        : result
          ? '审查完成'
          : sources.length
            ? '待审查'
            : '等待材料';

  return (
    <div
      className={`app-shell floating-panel ${expanded ? 'expanded' : 'compact'} ${inputVisible ? 'show-input' : ''}`}
    >
      <ToolRail
        busy={busy}
        canClear={!!sources.length}
        onInput={inputAction}
        onSettings={() => setSettingsOpen(true)}
        onClear={() =>
          perform(async () => {
            await request('clear');
            setSources([]);
            setDocuments([]);
            setShowOriginal(false);
            setResult(null);
            setConversation([]);
            setConsent(false);
            setSelected('');
            setHighlight(null);
            setQuestion('');
            setInputVisible(false);
          }, '清理会话')
        }
      />
      <div className="panel-body">
        <header className="panel-header">
          <h1>协议审查</h1>
          <span className="panel-phase" data-busy={busy} data-error={!!error}>
            <i />
            {phaseLabel}
          </span>
          <div className="header-actions">
            <button
              aria-label={expanded ? '收起' : '展开'}
              title={expanded ? '收起' : '展开'}
              onClick={() => expand(!expanded)}
            >
              <Icon name={expanded ? 'collapse' : 'expand'} size={17} />
            </button>
            <button aria-label="隐藏" title="隐藏（Esc）" onClick={() => api?.shell?.hide()}>
              <Icon name="close" size={17} />
            </button>
          </div>
        </header>
        <div className="panel-navigation" role="group" aria-label="工作区视图">
          <button aria-pressed={!inputVisible} onClick={() => setInputVisible(false)}>
            审查
          </button>
          <button aria-pressed={inputVisible} onClick={() => setInputVisible(true)}>
            材料 <span>{sources.length}</span>
          </button>
          {expanded && <span className="split-label">结果与正文对照</span>}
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
              setShowOriginal(true);
              setSelected(id);
              setHighlight(null);
              setInputVisible(false);
              expand(true);
            }}
            onRemove={removeSource}
            action={shellAction}
            onActionHandled={() => setShellAction(null)}
          />
          <section className="review-pane">
            <div className="workspace">
              {sources.length > 0 && (
                <div className="source-context">
                  <Icon name="file" size={14} />
                  <span title={currentSource?.title || sources[0].title}>
                    {currentSource?.title || sources[0].title}
                  </span>
                  <button onClick={() => setInputVisible(true)}>
                    {sources.length} 份材料
                    <Icon name="chevron" size={12} />
                  </button>
                </div>
              )}
              {busy ? (
                <div className="review-progress" role="status">
                  <span className="progress-track" />
                  <h2>{progress || '正在处理'}</h2>
                  <p>可以隐藏面板，完成后会显示预览。</p>
                  {tokens > 0 && (
                    <span className="small muted">本轮累计 {tokens.toLocaleString()} tokens</span>
                  )}
                </div>
              ) : !result ? (
                <ReviewStart sources={sources} onInput={inputAction} onFiles={addFiles} />
              ) : !expanded ? (
                <ReviewPreview result={result} onExpand={() => expand(true)} />
              ) : (
                <ReviewResults
                  result={result}
                  busy={false}
                  conversation={conversation}
                  onCitation={showCitation}
                  onExport={() =>
                    api
                      ?.exportReport(reportMarkdown(result, sources, modelLabel))
                      .catch((e) => setError(errorMessage(e)))
                  }
                />
              )}
            </div>
            {sources.length > 0 && (
              <ReviewComposer
                question={question}
                onQuestion={setQuestion}
                consent={consent}
                onConsent={setConsent}
                related={related}
                onRelated={setRelated}
                modelLabel={modelLabel}
                busy={busy}
                canCancel={!!task.current}
                result={result}
                hasHistory={!!conversation.length}
                onReview={() => review()}
                onCancel={() =>
                  request('cancel', { request_id: task.current }).catch((e) =>
                    setError(errorMessage(e)),
                  )
                }
              />
            )}
          </section>
          <DocumentReader
            documents={documents}
            sources={sources}
            source={currentSource || sources[0]}
            highlight={highlight}
            showOriginal={showOriginal}
            onOriginal={showCitation}
            onBody={() => setShowOriginal(false)}
          />
        </main>
      </div>
      {captureOpen && (
        <Capture
          close={() => setCaptureOpen(false)}
          submitted={addSource}
          modelLabel={modelLabel}
          configured={modelConfigured}
          openSettings={() => setSettingsOpen(true)}
          existingTitles={sources.map((source) => source.title)}
          initialQuestion={question}
          startReview={async (source, prompt) => {
            addSource(source);
            setConsent(true);
            setRelated(false);
            setCaptureOpen(false);
            await review({ question: prompt, consent: true, related: false });
          }}
        />
      )}
      {settingsOpen && (
        <SettingsPanel
          close={() => setSettingsOpen(false)}
          saved={() => {
            setConsent(false);
            refreshSettings();
          }}
        />
      )}
    </div>
  );
}
