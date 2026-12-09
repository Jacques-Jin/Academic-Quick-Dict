// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { getIndexEpoch } from '../src/modules/packs/indexEpoch';
import type { PacksApi } from '../src/modules/packs/packsApi';
import { PacksPage } from '../src/pages/PacksPage';
import { APP_ROOT } from '../server/config';
import { diffPacks } from '../server/services/packs/diff';
import { validatePackInput } from '../server/services/packs/validate';
import type {
  Entry,
  ImportApplied,
  ImportPreview,
  InstalledPack,
  PackImportInput,
  PackManifest,
  PackState,
} from '../src/types';

const FIXTURES = path.join(APP_ROOT, 'tests', 'fixtures', 'packs');

function fixture(name: string): { manifest: PackManifest; entries: Entry[] } {
  const dir = path.join(FIXTURES, name);
  return {
    manifest: JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as PackManifest,
    entries: JSON.parse(fs.readFileSync(path.join(dir, 'entries.json'), 'utf8')) as Entry[],
  };
}

function jsonFile(name: string, value: unknown): File {
  return new File([JSON.stringify(value)], name, { type: 'application/json' });
}

const INDEX = { packs: 1, entryCount: 35, shards: 20, shardBytes: 1024, maxShardBytes: 128, metaBytes: 512 };

interface FakePacks {
  api: PacksApi;
  calls: {
    preview: PackImportInput[];
    apply: PackImportInput[];
    state: { id: string; patch: Partial<PackState> }[];
    remove: string[];
  };
  packs: InstalledPack[];
}

/** 用真实的校验与差异逻辑算预览，页面只负责展示 */
function createFakePacks(installed: InstalledPack[]): FakePacks {
  const calls: FakePacks['calls'] = { preview: [], apply: [], state: [], remove: [] };
  const fake: FakePacks = { calls, packs: [...installed], api: null as unknown as PacksApi };

  fake.api = {
    installed: vi.fn(async () => [...fake.packs]),

    preview: vi.fn(async (input: PackImportInput): Promise<ImportPreview> => {
      calls.preview.push(input);
      const check = validatePackInput({ manifest: input.manifest, entries: input.entries });
      const manifest = check.manifest;
      if (!manifest) {
        return {
          ok: false,
          errors: check.errors.slice(0, 20),
          hashOk: false,
          computedHash: check.computedHash,
          manifest: null,
          installed: null,
          diff: null,
          totals: { before: 0, after: 0 },
        };
      }
      const current = fake.packs.find((pack) => pack.manifest.id === manifest.id);
      const oldEntries = current ? fixture('neuro-en-v0.1').entries : [];
      return {
        ok: check.ok,
        errors: check.errors.slice(0, 20),
        hashOk: check.hashOk,
        computedHash: check.computedHash,
        manifest,
        installed: current?.manifest ?? null,
        diff: diffPacks(oldEntries, check.entries),
        totals: { before: oldEntries.length, after: check.entries.length },
      };
    }),

    apply: vi.fn(async (input: PackImportInput): Promise<ImportApplied> => {
      calls.apply.push(input);
      const check = validatePackInput({ manifest: input.manifest, entries: input.entries });
      const manifest = check.manifest!;
      const had = fake.packs.some((pack) => pack.manifest.id === manifest.id);
      const pack: InstalledPack = {
        manifest: { ...manifest, sha256: check.computedHash },
        state: { enabled: true, highlight: true },
      };
      fake.packs = [...fake.packs.filter((item) => item.manifest.id !== manifest.id), pack];
      return { pack, backup: had ? '.backup/neuro-en-0.1.0-abcd1234' : null, index: INDEX };
    }),

    setState: vi.fn(async (id: string, patch: Partial<PackState>) => {
      calls.state.push({ id, patch });
      const current = fake.packs.find((pack) => pack.manifest.id === id)!;
      const next: InstalledPack = {
        manifest: current.manifest,
        state: { ...current.state, ...patch },
      };
      fake.packs = fake.packs.map((pack) => (pack.manifest.id === id ? next : pack));
      return next;
    }),

    remove: vi.fn(async (id: string) => {
      calls.remove.push(id);
      fake.packs = fake.packs.filter((pack) => pack.manifest.id !== id);
      return { ok: true, backup: '.backup/neuro-en-0.2.0-abcd1234', index: INDEX };
    }),
  };

  return fake;
}

function renderPacks(fake: FakePacks) {
  return render(
    <>
      <PacksPage api={fake.api} />
      <ToastHost />
    </>,
  );
}

beforeEach(() => {
  localStorage.clear();
  // Toast 是模块级状态，不清会让上一个用例的提示串进来
  toast.clear();
});

describe('词库清单与开关（PRD F8、A18）', () => {
  it('列出已装词库的名称、版本、条数与指纹', async () => {
    const v01 = fixture('neuro-en-v0.1');
    renderPacks(createFakePacks([{ manifest: v01.manifest, state: { enabled: true, highlight: true } }]));

    const card = await screen.findByLabelText(v01.manifest.name);
    expect(within(card).getByText(`v${v01.manifest.version}`)).toBeInTheDocument();
    expect(within(card).getByText('25 条')).toBeInTheDocument();
    expect(within(card).getByText(v01.manifest.sha256)).toBeInTheDocument();
    expect(within(card).getByRole('checkbox', { name: '启用' })).toBeChecked();
    expect(within(card).getByRole('checkbox', { name: '取词高亮' })).toBeChecked();
  });

  it('关掉取词高亮后写回状态并让索引失效', async () => {
    const user = userEvent.setup();
    const v01 = fixture('neuro-en-v0.1');
    const fake = createFakePacks([{ manifest: v01.manifest, state: { enabled: true, highlight: true } }]);
    renderPacks(fake);
    const before = getIndexEpoch();

    await user.click(await screen.findByRole('checkbox', { name: '取词高亮' }));

    await waitFor(() => expect(fake.calls.state).toEqual([{ id: 'neuro-en', patch: { highlight: false } }]));
    expect(getIndexEpoch()).toBe(before + 1);
    expect(screen.getByRole('checkbox', { name: '取词高亮' })).not.toBeChecked();
  });

  it('停用词库后高亮开关不可再改，重新启用后恢复', async () => {
    const user = userEvent.setup();
    const v01 = fixture('neuro-en-v0.1');
    const fake = createFakePacks([{ manifest: v01.manifest, state: { enabled: true, highlight: true } }]);
    renderPacks(fake);

    await user.click(await screen.findByRole('checkbox', { name: '启用' }));

    await waitFor(() => expect(screen.getByRole('checkbox', { name: '取词高亮' })).toBeDisabled());
    expect(fake.calls.state).toEqual([{ id: 'neuro-en', patch: { enabled: false } }]);

    await user.click(screen.getByRole('checkbox', { name: '启用' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: '取词高亮' })).toBeEnabled());
  });

  it('移除词库要先确认，确认后列表清空', async () => {
    const user = userEvent.setup();
    const v01 = fixture('neuro-en-v0.1');
    const fake = createFakePacks([{ manifest: v01.manifest, state: { enabled: true, highlight: true } }]);
    renderPacks(fake);

    await user.click(await screen.findByRole('button', { name: '移除' }));
    expect(fake.calls.remove).toEqual([]);
    expect(screen.getByText('移除后词条不再可查，生词本只留快照')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '确认移除' }));

    await waitFor(() => expect(fake.calls.remove).toEqual(['neuro-en']));
    expect(await screen.findByText('还没有安装任何词库')).toBeInTheDocument();
    expect(screen.getByText(/备份在 packs\/\.backup\/neuro-en-0\.2\.0-/)).toBeInTheDocument();
  });
});

describe('导入差异与风险确认（A16、A17）', () => {
  it('选 manifest.json 与 entries.json 后预览 +12 / -2 / ~5，应用后刷新清单', async () => {
    const user = userEvent.setup();
    const v01 = fixture('neuro-en-v0.1');
    const v02 = fixture('neuro-en-v0.2');
    const fake = createFakePacks([{ manifest: v01.manifest, state: { enabled: true, highlight: true } }]);
    renderPacks(fake);
    const before = getIndexEpoch();

    await user.upload(screen.getByLabelText('选择词库文件'), [
      jsonFile('manifest.json', v02.manifest),
      jsonFile('entries.json', v02.entries),
    ]);

    const dialog = await screen.findByRole('dialog', { name: '导入差异预览' });
    expect(within(dialog).getByText(`导入 ${v02.manifest.name} v0.2.0`)).toBeInTheDocument();
    expect(within(dialog).getByText('已装 v0.1.0 → v0.2.0')).toBeInTheDocument();
    expect(within(dialog).getByText('25 → 35')).toBeInTheDocument();

    const counts = within(dialog).getByLabelText('差异摘要');
    expect(counts).toHaveTextContent('+12');
    expect(counts).toHaveTextContent('-2');
    expect(counts).toHaveTextContent('~5');
    expect(within(dialog).getByRole('heading', { name: '新增（12）' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: '删除（2）' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: '修改（5）' })).toBeInTheDocument();

    const changed = within(dialog).getByRole('heading', { name: '修改（5）' }).closest('.diff-list')!;
    expect(changed).toHaveTextContent('electrode');
    expect(changed).toHaveTextContent('definitions');

    await user.click(within(dialog).getByRole('button', { name: '应用' }));

    await waitFor(() => expect(fake.calls.apply).toHaveLength(1));
    expect(fake.calls.apply[0].acknowledgeRisk).toBe(false);
    expect(fake.calls.apply[0].entries).toEqual(v02.entries);
    expect(getIndexEpoch()).toBe(before + 1);
    expect(await screen.findByText('v0.2.0')).toBeInTheDocument();
    expect(screen.getByText('35 条')).toBeInTheDocument();
    expect(screen.getByText(/旧版本备份在 packs\/\.backup\/neuro-en-0\.1\.0-/)).toBeInTheDocument();
  });

  it('单个同时含 manifest 与 entries 的 JSON 也能导入', async () => {
    const user = userEvent.setup();
    const v02 = fixture('neuro-en-v0.2');
    const fake = createFakePacks([]);
    renderPacks(fake);

    await user.upload(
      screen.getByLabelText('选择词库文件'),
      jsonFile('neuro-en.json', { manifest: v02.manifest, entries: v02.entries }),
    );

    const dialog = await screen.findByRole('dialog', { name: '导入差异预览' });
    expect(within(dialog).getByText('新词库 → v0.2.0')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('差异摘要')).toHaveTextContent('+35');
    expect(fake.calls.preview[0].entries).toEqual(v02.entries);
  });

  it('只给 manifest.json 时提示还缺 entries.json，不发预览', async () => {
    const user = userEvent.setup();
    const v02 = fixture('neuro-en-v0.2');
    const fake = createFakePacks([]);
    renderPacks(fake);

    await user.upload(screen.getByLabelText('选择词库文件'), jsonFile('manifest.json', v02.manifest));

    expect(await screen.findByText('还缺 entries.json')).toBeInTheDocument();
    expect(fake.calls.preview).toEqual([]);
  });

  it('指纹被篡改时出现红色警告并阻止导入，勾选知悉风险后可继续', async () => {
    const user = userEvent.setup();
    const v01 = fixture('neuro-en-v0.1');
    const tampered = fixture('neuro-en-v0.2');
    tampered.manifest = { ...tampered.manifest, sha256: 'deadbeef'.repeat(8) };
    const fake = createFakePacks([{ manifest: v01.manifest, state: { enabled: true, highlight: true } }]);
    renderPacks(fake);

    await user.upload(screen.getByLabelText('选择词库文件'), [
      jsonFile('manifest.json', tampered.manifest),
      jsonFile('entries.json', tampered.entries),
    ]);

    const dialog = await screen.findByRole('dialog', { name: '导入差异预览' });
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('指纹与词条内容不一致');
    expect(within(dialog).getByRole('button', { name: '应用' })).toBeDisabled();

    await user.click(within(dialog).getByRole('checkbox', { name: '我已知悉风险，仍要导入' }));
    expect(within(dialog).getByRole('button', { name: '应用' })).toBeEnabled();

    await user.click(within(dialog).getByRole('button', { name: '应用' }));

    await waitFor(() => expect(fake.calls.apply).toHaveLength(1));
    expect(fake.calls.apply[0].acknowledgeRisk).toBe(true);
  });

  it('词条格式有误时列出错误，应用按钮不可用', async () => {
    const user = userEvent.setup();
    const broken = fixture('neuro-en-v0.1');
    broken.entries = broken.entries.map((entry, index) =>
      index === 0 ? { ...entry, definitions: [] } : entry,
    );
    const fake = createFakePacks([]);
    renderPacks(fake);

    await user.upload(screen.getByLabelText('选择词库文件'), [
      jsonFile('manifest.json', broken.manifest),
      jsonFile('entries.json', broken.entries),
    ]);

    const dialog = await screen.findByRole('dialog', { name: '导入差异预览' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('词库格式有误');
    expect(within(dialog).getByText(/definitions 必须为非空字符串数组/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '应用' })).toBeDisabled();
    expect(fake.calls.apply).toEqual([]);
  });
});
