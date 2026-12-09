export interface EntryAliases {
  /** 中文名全拼，带空格，用于展示；匹配时去空格 */
  pinyin: string;
  /** 中文名拼音首字母 */
  initials: string;
  /** 英文首字母缩写 */
  acronym: string;
  /** 法文别名或缩写，可空 */
  fr: string;
}

export interface EntrySource {
  packId: string;
  packHash: string;
  updatedAt: string;
}

export interface Entry {
  id: string;
  term: string;
  term_zh: string;
  phonetic: string;
  definitions: string[];
  examples: string[];
  fields: string[];
  related: string[];
  synonyms: string[];
  aliases: EntryAliases;
  highlight: boolean;
  source: EntrySource;
  /** 可选排序权重，越小越靠前；自建词条缺省按 0，兜底词库填词频 */
  weight?: number;
}

export interface PackManifest {
  id: string;
  name: string;
  version: string;
  schema_version: number;
  entry_count: number;
  sha256: string;
  note: string;
  highlight_default: boolean;
  built_at: string;
}

export interface PackState {
  enabled: boolean;
  highlight: boolean;
}

export type PackStateMap = Record<string, PackState>;

export interface InstalledPack {
  manifest: PackManifest;
  state: PackState;
}

/** 重建索引后的体积摘要 */
export interface IndexSummary {
  packs: number;
  entryCount: number;
  shards: number;
  shardBytes: number;
  maxShardBytes: number;
  metaBytes: number;
}

export interface ChangedEntry {
  id: string;
  term: string;
  /** 发生变化的字段名 */
  fields: string[];
  before: Entry;
  after: Entry;
}

export interface PackDiff {
  added: Entry[];
  removed: Entry[];
  changed: ChangedEntry[];
  counts: { added: number; removed: number; changed: number };
}

/** 导入请求体：客户端只解析 JSON，校验在服务端 */
export interface PackImportInput {
  manifest: unknown;
  entries: unknown;
  acknowledgeRisk?: boolean;
}

export interface ImportPreview {
  ok: boolean;
  errors: string[];
  hashOk: boolean;
  computedHash: string;
  manifest: PackManifest | null;
  /** 同 id 已装版本；新词库为 null */
  installed: PackManifest | null;
  diff: PackDiff | null;
  totals: { before: number; after: number };
}

export interface ImportApplied {
  pack: InstalledPack;
  /** 旧版本备份目录（相对 packs/），首次安装为 null */
  backup: string | null;
  index: IndexSummary;
}

export interface PackRemoval {
  ok: boolean;
  backup: string | null;
  index: IndexSummary;
}

export type AliasKind = 'acr' | 'py' | 'ini' | 'fr';

/** 索引行：紧凑字段，键名短以控制体积 */
export interface IndexRow {
  /** entry id */
  i: string;
  /** 原始词形，用于展示 */
  t: string;
  /** 归一化词形，用于匹配 */
  n: string;
  /** 别名值（已归一化） */
  a: string[];
  /** 与 a 等长的别名类型 */
  ak: AliasKind[];
  /** 排序权重，越小越靠前；自建词条为 0，ECDICT 为词频 */
  f: number;
  /** 所属词库 id */
  p: string;
  /** 是否参与取词高亮 */
  h: 0 | 1;
  /** 中文名，只用于建议行展示；PRD 5.1 未把中文名列为可检索别名 */
  z: string;
  /** 音标 */
  ph: string;
  /** 首个学科，用于建议行 chip */
  fd: string;
}

export interface IndexPackInfo {
  id: string;
  name: string;
  version: string;
  academic: boolean;
  enabled: boolean;
  highlight: boolean;
  entry_count: number;
}

export interface SearchIndexDoc {
  version: 1;
  built_at: string;
  packs: IndexPackInfo[];
  entries: IndexRow[];
}

export interface IndexShardInfo {
  /** 分片键：a–z、0–9 或 other */
  key: string;
  /** 相对 packs/ 的文件路径 */
  file: string;
  rows: number;
  bytes: number;
}

/** packs/index.json 的内容：只含词库信息与分片清单，不含索引行 */
export interface SearchIndexMeta {
  version: 1;
  built_at: string;
  packs: IndexPackInfo[];
  entry_count: number;
  shards: IndexShardInfo[];
}

export interface IndexShardDoc {
  key: string;
  rows: IndexRow[];
}

export interface SearchHit {
  id: string;
  term: string;
  term_zh: string;
  phonetic: string;
  field: string;
  packId: string;
  academic: boolean;
  highlight: boolean;
  matchKind: 'term' | 'alias';
  matchField: AliasKind | 'term';
  /** 英文首字母缩写（已归一化的小写）；单词词条没有缩写时为空串 */
  acronym: string;
  weight: number;
}

export type SearchMode = 'auto' | 'en' | 'pinyin' | 'acronym';

export interface FeedbackRecord {
  entry_id: string;
  pack_id: string;
  pack_hash: string;
  type: '不够详细' | '看不懂' | '错误' | '其他';
  note: string;
  time: string;
  version: string;
}

export type FeedbackType = FeedbackRecord['type'];

/** 提交反馈时由界面填的字段；时间与版本由服务端补 */
export interface FeedbackInput {
  entry_id: string;
  pack_id: string;
  pack_hash: string;
  type: FeedbackType;
  note: string;
}

export interface FeedbackFileInfo {
  /** 相对词典根的路径，界面展示与复制用 */
  file: string;
  /** 绝对路径 */
  path: string;
  /** 文件内容的 SHA-256；文件还不存在时为 null */
  sha256: string | null;
  bytes: number;
}

export interface FeedbackState extends FeedbackFileInfo {
  records: FeedbackRecord[];
  /** 解析不了的行数 */
  malformed: number;
}

export interface FeedbackAppended {
  record: FeedbackRecord;
  state: FeedbackState;
}

export interface CacheInfo {
  /** 缓存目录里 scan.db 及其 WAL/SHM 的字节数合计 */
  bytes: number;
  files: string[];
}

export interface OcrAssets {
  quantized: { present: boolean; bytes: number };
  standard: { present: boolean; bytes: number };
}

export interface ScanHit {
  /** 文献的绝对路径（posix 分隔符）；多个语料根目录下唯一 */
  doc: string;
  page: number;
  sentence: string;
  term: string;
  offset: number;
}

export interface ScanStats {
  scanned: number;
  docs_hit: number;
  skipped_no_text: number;
  failed: number;
  duration_ms: number;
}

/** 扫描进度（SSE 的 progress 事件） */
export interface ScanProgressEvent {
  done: number;
  total: number;
  file: string;
  percent: number;
  etaMs: number | null;
}

/** 扫描结束（SSE 的 done / cancelled 事件） */
export interface ScanDoneEvent {
  cancelled: boolean;
  stats: ScanStats;
  failures: { path: string; error: string }[];
  extracted: number;
  reused: number;
}

export interface ScanMeta {
  roots: string[];
  includeMd: boolean;
  corpus: { pdfs: number; mds: number; bytes: number };
  cachedAt: string | null;
  stats: ScanStats | null;
  pending: { added: number; changed: number; removed: number };
  running: boolean;
}

export interface ScanHitsResult {
  term: string;
  cachedAt: string | null;
  total: number;
  hits: ScanHit[];
  elapsedMs: number;
}

export interface Settings {
  service_url: string;
  ocr_quality: 'quantized' | 'standard';
  motion: 'standard' | 'reduced' | 'off';
  /** 语料根目录列表；空表示用默认语料目录 */
  scan_roots: string[];
  scan_md: boolean;
  scan_scanned_pdf: boolean;
}

/** 生词本快照：加入时的词条要点，词库移除后仍可展示（PRD 5.6） */
export interface WordSnapshot {
  term: string;
  term_zh: string;
  phonetic: string;
  definitions: string[];
  packId: string;
  packHash: string;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export interface TagWithCount extends Tag {
  count: number;
}

export interface WordbookItem {
  entryId: string;
  addedAt: string;
  snapshot: WordSnapshot;
  tags: Tag[];
  /** 词库已移除：只能看快照 */
  packMissing: boolean;
}

export type WordSort = 'added' | 'alpha';

export interface WordFilter {
  tagIds?: number[];
  sort?: WordSort;
}

export interface RecentQuery {
  query: string;
  at: string;
}

/** 导出/导入用的可移植结构：tag 关联用名称而不是自增 id */
export interface UserDataPayload {
  words: { entryId: string; addedAt: string; snapshot: WordSnapshot }[];
  tags: { name: string; color: string }[];
  entryTags: { entryId: string; tagName: string }[];
  settings: Record<string, string>;
  recent: RecentQuery[];
}

export interface UserDataExport extends UserDataPayload {
  schema: 'quickdict-userdata';
  version: 1;
  exportedAt: string;
  /** 载荷规范化 JSON 的 SHA-256，导入时校验 */
  payloadSha256: string;
}

export interface ImportConflict {
  kind: 'word' | 'tag' | 'setting';
  key: string;
  detail: string;
}

export interface ImportSummary {
  words: { added: number; updated: number };
  tags: { added: number; updated: number };
  entryTags: { added: number };
  settings: { added: number; updated: number };
  recent: { added: number };
  conflicts: ImportConflict[];
}

export interface ExportResult {
  data: UserDataExport;
  /** 桌面端由服务写到 userdata/export-YYYYMMDD.json；平板端为 null，改走浏览器下载 */
  file: string | null;
}
