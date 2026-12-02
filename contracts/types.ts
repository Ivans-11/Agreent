export interface Block {
  id: string;
  text: string;
  page: number | null;
}
export interface Source {
  id: string;
  title: string;
  kind: string;
  origin: string;
  acquired_at: string;
  sha256: string;
  blocks: Block[];
  links: string[];
  warnings: string[];
  completeness: string;
  image: string | null;
}
export interface Citation {
  source_id: string;
  block_id: string;
  quote: string;
}
export interface OrganizedDocument {
  id: string;
  title: string;
  version: string;
  scope_note: string;
  parts: {
    layout: 'heading' | 'paragraphs' | 'list' | 'table_row';
    transcribed: boolean;
    pieces: { text: string; markdown?: string; citation: Citation }[];
  }[];
}
export interface Finding {
  category: string;
  level: '需重点关注' | '需要确认' | '一般说明';
  title: string;
  explanation: string;
  conditions: string;
  suggestion: string;
  citations: Citation[];
}
export interface Review {
  summary: string;
  findings: Finding[];
  uncertainties: string[];
}
export interface Coverage {
  source_id: string;
  title: string;
  read: number;
  total: number;
  completeness: string;
  warnings: string[];
}
export interface Result {
  status: 'completed' | 'waiting';
  review?: Review;
  question?: string;
  documents?: OrganizedDocument[];
  coverage: Coverage[];
  tokens: number;
  estimated: boolean;
}
export type ConversationEntry = { id: string } & (
  | { kind: 'materials'; materials: Pick<Source, 'id' | 'title' | 'kind' | 'origin'>[] }
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; result: Result }
  | { kind: 'notice'; text: string }
);
export interface Settings {
  wire_api: 'chat' | 'responses';
  reasoning_effort: '' | 'low' | 'medium' | 'high';
  base_url: string;
  model: string;
  api_key: string;
  max_tokens: number;
  token_budget: number;
  context_window: number;
  has_key?: boolean;
  secure_storage?: boolean;
}
export interface EngineEvent {
  event: string;
  request_id?: string;
  seq?: number;
  data: any;
}
export interface WindowChoice {
  id: string;
  name: string;
  thumbnail: string;
}
export interface WindowPermissions {
  platform: string;
  application: boolean | null;
  engine: boolean | null;
  screen_capture: boolean | null;
}
export interface Bridge {
  saveSession(view: SessionView): Promise<boolean>;
  loadSession(): Promise<RestoredSession | null>;
  shell?: {
    get(): Promise<ShellState>;
    menu(open: boolean): Promise<void>;
    open(action: ShellAction): Promise<void>;
    hide(): Promise<void>;
    expand(value: boolean): Promise<void>;
    status(phase: ShellState['phase']): Promise<void>;
    drag(stage: 'start' | 'move' | 'end'): Promise<void>;
    onState(callback: (state: ShellState) => void): () => void;
    onAction(callback: (action: ShellAction) => void): () => void;
  };
  request(id: string, method: string, params: unknown): Promise<any>;
  onEvent(callback: (event: EngineEvent) => void): () => void;
  pickFile(requestId: string): Promise<Source | null>;
  importDroppedFile(file: File, requestId: string): Promise<Source>;
  pickPdfPages(pages: number[], requestId: string): Promise<Source[]>;
  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<{ persisted: boolean }>;
  listWindows(): Promise<WindowChoice[]>;
  getWindowPermissions(): Promise<WindowPermissions>;
  openAccessibilitySettings(): Promise<void>;
  openScreenRecordingSettings(): Promise<void>;
  captureWindow(id: string): Promise<{ data: string; name: string }>;
  bindWindow(
    id: string,
    allowScroll: boolean,
    allowInteract?: boolean,
    allowCapture?: boolean,
    allowFollow?: boolean,
  ): Promise<Source>;
  exportReport(content: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
}

export interface SessionView {
  question: string;
  selected: string;
  showOriginal: boolean;
  expanded: boolean;
}
export interface RestoredSession {
  sources: Source[];
  documents: OrganizedDocument[];
  result: Result | null;
  conversation: ConversationEntry[];
  recoverable: boolean;
  tokens: number;
  resume_model: string;
  view: SessionView;
}

export type ShellAction = 'text' | 'url' | 'file' | 'capture' | 'preview' | 'settings';
export interface ShellState {
  direction?: { horizontal: 'left' | 'right'; vertical: 'up' | 'down' };
  menuOpen: boolean;
  expanded: boolean;
  visible: boolean;
  phase: 'idle' | 'busy' | 'ready' | 'error';
}

declare global {
  interface Window {
    agreement?: Bridge;
  }
}
