export type ColorSchemeId =
  | "linen"
  | "slate"
  | "graphite"
  | "evergreen"
  | "iris"
  | "tangerine"
  | "lagoon";

export type AppearanceMode = "system" | "light" | "dark";
export type ResolvedAppearance = "light" | "dark";
export type SessionViewMode = "notes" | "split" | "transcript";
export type DisplayMode = "clean" | "continuous" | "timestamps" | "sources";
export type HistorySort =
  | "newest"
  | "oldest"
  | "title"
  | "title-desc"
  | "longest"
  | "shortest";
export type HistoryGroup = "none" | "date" | "type" | "tag";
export type HistoryTypeFilter = "all" | "meeting" | "transcript";

export interface TimeRange {
  start?: number;
  end?: number;
}

export interface DownloadProgress {
  status?: string;
  downloaded?: number;
  total?: number;
  estimated?: boolean;
  speed?: number;
  eta?: number;
}

export interface Job {
  id: string;
  title: string;
  customTitle?: string;
  source: string;
  kind: string;
  state: string;
  progress: number;
  duration: number;
  processed: number;
  elapsed: number;
  error?: string;
  urlSignInRequired?: boolean;
  sessionId?: string;
  modelId?: string;
  retain: boolean;
  range?: TimeRange;
  download?: DownloadProgress;
}

export interface LiveState {
  active: boolean;
  paused?: boolean;
  state: string;
  mode: number;
  modelId?: string;
  sessionId: string;
  started?: string;
  error?: string;
  review?: string;
}

export interface ModelSpec {
  id: string;
  name: string;
  use: string;
  description: string;
  bytes: number;
}

export interface ModelStatus {
  id?: string;
  managed?: boolean;
  path: string;
  state: string;
  detail: string;
}

export interface ModelDownload {
  id: string;
  bytes: number;
  total?: number;
}

export type ReasoningLevel = "" | "off" | "low" | "medium" | "high" | "xhigh";

export interface ModelInventory {
  busy?: boolean;
  download?: ModelDownload | null;
  statuses?: Record<string, ModelStatus>;
  states?: Record<string, ModelStatus>;
}

export interface MeetingTemplate {
  id: string;
  name: string;
  description: string;
  style: string;
  prompt: string;
}

export interface MeetingPrompts {
  documentStyle?: string;
  summary?: string;
  enhancement?: string;
}

export interface URLAuth {
  mode?: string;
  browser?: string;
  profile?: string;
  cookiesFile?: string;
  cookiesPath?: string;
}

export interface Settings {
  defaultModel?: string;
  askModel?: boolean;
  modelPath: string;
  modelDir: string;
  language: string;
  prompt: string;
  skipQuietImports?: boolean;
  liveReview?: boolean;
  liveReviewModel?: string;
  meetingProvider?: string;
  meetingModel?: string;
  meetingAccount?: string;
  meetingReasoning?: ReasoningLevel;
  meetingBaseUrl?: string;
  meetingProviderLabel?: string;
  meetingPrompts?: MeetingPrompts;
  customTemplates?: MeetingTemplate[];
  skipCloudConfirm?: boolean;
  audioDevice?: string;
  retainLiveAudio?: boolean;
  menuBarIcon: boolean;
  urlAuth?: URLAuth;
}

export interface Segment {
  id: string;
  sessionId: string;
  text: string;
  start: number;
  end: number;
  source: string;
  final: boolean;
  untimed?: boolean;
}

export interface MeetingCitation {
  text: string;
  quote: string;
  segmentId?: string;
  start?: number;
}

export interface MeetingSummaryVersion {
  summary: string;
  model?: string;
  updated?: string;
  templateId?: string;
  evidence?: MeetingCitation[];
  fingerprint?: string;
}

export interface Meeting {
  revision: number;
  notes: string;
  summary: string;
  summaryModel?: string;
  summaryUpdated?: string;
  summaryFingerprint?: string;
  summaryStale?: boolean;
  templateId?: string;
  evidence?: MeetingCitation[];
  history?: MeetingSummaryVersion[];
  suggestedTitle?: string;
}

export interface Session {
  modelId?: string;
  id: string;
  title: string;
  created: string;
  duration: number;
  range?: TimeRange;
  type: string;
  source: string;
  mediaPath?: string;
  status: string;
  folder?: string;
  tags?: string[];
  preferredView?: SessionViewMode | "";
  attendees?: string[];
  preview: string;
  corrections: Record<string, string>;
  suggestions?: Record<string, string>;
  meeting?: Meeting | null;
  segments?: Segment[];
}

export interface SearchHit {
  sessionId: string;
  title?: string;
  snippet?: string;
  segmentId?: string;
  start?: number;
}

export interface MeetingSummaryState {
  available?: boolean;
  ready?: boolean;
  busy?: boolean;
  sessionId?: string;
  preview?: string;
  provider?: string;
  providerName?: string;
  modelId?: string;
  account?: string;
  accountLabel?: string;
  reasoning?: ReasoningLevel;
  usageLimited?: boolean;
}

export interface MeetingProviderInfo {
  id: string;
  name: string;
  category?: "plan" | "api";
  defaultModel: string;
  description?: string;
  supportsBaseUrl?: boolean;
  hasKey: boolean;
}

export interface AntigravityModel {
  id: string;
  name: string;
  variants?: Record<string, string>;
  supportsEffort?: boolean;
}

export interface AntigravityStatus {
  installed: boolean;
  binaryPath?: string;
  signedIn: boolean;
  account?: string;
  models?: AntigravityModel[];
  error?: string;
}

export interface ChatGPTModel {
  id: string;
  name: string;
}

export interface ChatGPTAccount {
  id: string;
  label: string;
  signedIn?: boolean;
  authorized?: boolean;
  models?: ChatGPTModel[];
}

export interface MeetingProvidersState {
  provider?: string;
  model?: string;
  account?: string;
  reasoning?: ReasoningLevel;
  baseUrl?: string;
  label?: string;
  providers?: MeetingProviderInfo[];
  chatGPTAccounts?: ChatGPTAccount[];
  antigravity?: AntigravityStatus;
  selected?: string;
  welcome?: boolean;
  notice?: string;
}

export interface AskMeetingRecipe {
  id: string;
  label: string;
  description: string;
}

export interface AskChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  error?: string;
  busy?: boolean;
}

export interface MeetingAskState {
  busy: boolean;
  text: string;
  error: string;
  messages?: AskChatMessage[];
}

export interface ToolCheck {
  available: boolean;
  path?: string;
}

export interface WorkflowDep {
  ready: boolean;
  missing?: string[];
  installCommand?: string;
}

export interface DependenciesReport {
  tools?: Record<string, ToolCheck>;
  file?: WorkflowDep;
  url?: WorkflowDep;
}

export interface MediaMeta {
  title?: string;
  duration: number;
  format?: string;
  extractor?: string;
  url?: string;
}

export interface AudioDevice {
  id?: string;
  name: string;
  default?: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  attendees?: string[];
  calendarColor?: string;
}

export interface CalendarStatus {
  status: "notDetermined" | "authorized" | "denied" | "restricted" | "unavailable";
}

export interface Snapshot {
  live: LiveState;
  model: ModelStatus;
  modelCatalog: ModelSpec[];
  modelInventory: ModelInventory;
  jobs: Job[];
  sessions: Session[];
  defaultModelId: string;
  settings: Settings;
  dependencies: DependenciesReport;
  output: string;
  tensorAcceleration?: string;
  hasSavedSettings?: boolean;
  meetingSummary: MeetingSummaryState;
  meetingProviders: MeetingProvidersState;
  meetingPromptDefaults?: MeetingPrompts;
  meetingTemplates: MeetingTemplate[];
  askRecipes: AskMeetingRecipe[];
  cleanupModel?: ModelSpec;
}

export interface BridgeEvent {
  type: string;
  data?: unknown;
}
