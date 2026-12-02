import { useEffect, useRef, useState } from 'react';
import type { Citation, Result, Source } from '../../../contracts/types';
import { api, request, errorMessage } from './bridge';
import SettingsPanel from './components/SettingsPanel';
import Capture from './components/CaptureWindow';
import ReviewResults from './components/ReviewResults';
import SourcePreview from './components/SourcePreview';
import { reportMarkdown } from './report';
import MaterialPanel from './components/MaterialPanel';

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
    request('ping').catch((e) => setError(errorMessage(e)));
    return off;
  }, []);
  useEffect(() => {
    if (highlight)
      document
        .getElementById(`block-${highlight.block_id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlight, selected]);

  function addSource(source: Source) {
    setSources((old) => [...old.filter((s) => s.id !== source.id), source]);
    setSelected(source.id);
    setResult(null);
    setHighlight(null);
    setConsent(false);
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
  }

  return (
    <div className="app-shell">
      <header>
        <div className="brand">
          <h1>协议审查</h1>
        </div>
        <div className="header-actions">
          <span className="model-status">{modelLabel}</span>
          <button disabled={busy} onClick={() => setSettingsOpen(true)}>
            模型设置
          </button>
          <button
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
            清空会话
          </button>
        </div>
      </header>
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
            setSelected(id);
            setHighlight(null);
          }}
          onRemove={removeSource}
        />

        <section className="workspace">
          <div className="review-heading">
            <h2>审查</h2>
          </div>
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
            <label className="check">
              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                onChange={(e) => setConsent(e.target.checked)}
              />
              同意将本次材料与问题发送给上方配置的模型服务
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
