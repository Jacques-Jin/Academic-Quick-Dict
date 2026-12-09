import path from 'node:path';
import { pinyin } from 'pinyin-pro';
import type { Entry, PackManifest } from '../src/types';
import { makeAcronym, makeEntryId } from '../src/modules/search/normalize';
import { writePack } from '../server/lib/packIo';
import { APP_ROOT, PACKS_DIR } from '../server/config';

const PACK_ID = 'neuro-en';
const UPDATED_AT = '2026-12-08';

interface Seed {
  term: string;
  term_zh: string;
  phonetic?: string;
  definitions: string[];
  examples?: string[];
  fields: string[];
  related?: string[];
  synonyms?: string[];
  acronym?: string;
  fr?: string;
}

const BASE: Seed[] = [
  {
    term: 'brain computer interface',
    term_zh: '脑机接口',
    phonetic: '/ˈbreɪn kəmˈpjuːtər ˈɪntərfeɪs/',
    definitions: [
      '在人脑与外部设备之间建立直接通信通路的技术，不依赖外周神经与肌肉。',
      '按信号来源可分为侵入式、半侵入式与非侵入式；非侵入式常用脑电信号。',
    ],
    examples: ['BCI systems decode neural signals into control commands.'],
    fields: ['生物医学工程', '神经科学'],
    related: ['electroencephalography', 'event related potential', 'motor imagery'],
    synonyms: ['brain-machine interface', 'neural interface'],
    acronym: 'BCI',
    fr: 'interface cerveau-machine',
  },
  {
    term: 'electroencephalography',
    term_zh: '脑电描记',
    phonetic: '/ɪˌlɛktroʊɛnˌsɛfəˈlɒɡrəfi/',
    definitions: ['用头皮电极记录大脑皮层电活动的技术，简称脑电（EEG）。', '记录到的信号幅度为微伏量级，需高增益低噪声放大。'],
    examples: ['Electroencephalography is the most common non-invasive BCI signal source.'],
    fields: ['神经科学', '生物医学工程'],
    related: ['electrode', 'artifact', 'reference electrode'],
    synonyms: ['EEG recording'],
    acronym: 'EEG',
    fr: 'électroencéphalographie',
  },
  {
    term: 'electrode',
    term_zh: '电极',
    phonetic: '/ɪˈlɛktroʊd/',
    definitions: ['与生物组织或电解质接触、用于引导或施加电流的导体。'],
    examples: ['Ag/AgCl electrodes are widely used for EEG recording.'],
    fields: ['电子工程', '生物医学工程'],
    related: ['dry electrode', 'wet electrode', 'impedance'],
    synonyms: [],
    fr: 'électrode',
  },
  {
    term: 'dry electrode',
    term_zh: '干电极',
    definitions: ['不需要导电膏即可与头皮接触的电极，多为金属针、柔性导电材料或 3D 打印结构。'],
    examples: ['Dry electrodes simplify setup but usually show higher impedance.'],
    fields: ['机械工程', '生物医学工程'],
    related: ['electrode', 'impedance', 'conductive gel'],
    synonyms: [],
    fr: 'électrode sèche',
  },
  {
    term: 'wet electrode',
    term_zh: '湿电极',
    definitions: ['需要导电膏或导电液降低接触阻抗的电极，信号质量稳定但准备时间长。'],
    fields: ['生物医学工程'],
    related: ['electrode', 'conductive gel', 'impedance'],
    synonyms: ['gel electrode'],
    fr: 'électrode humide',
  },
  {
    term: 'impedance',
    term_zh: '阻抗',
    phonetic: '/ɪmˈpiːdəns/',
    definitions: ['电路或接触界面对交流电流的总阻碍，电极-皮肤界面阻抗过高会引入噪声。'],
    examples: ['Electrode impedance below 10 kΩ is commonly required for EEG.'],
    fields: ['电子工程'],
    related: ['electrode', 'amplifier', 'artifact'],
    synonyms: [],
    fr: 'impédance',
  },
  {
    term: 'amplifier',
    term_zh: '放大器',
    phonetic: '/ˈæmplɪfaɪər/',
    definitions: ['把微弱生物电信号放大到可采集幅度的电路，脑电放大器需高共模抑制比与低噪声。'],
    fields: ['电子工程'],
    related: ['differential amplifier', 'common mode rejection ratio', 'signal to noise ratio'],
    synonyms: [],
    fr: 'amplificateur',
  },
  {
    term: 'differential amplifier',
    term_zh: '差分放大器',
    definitions: ['放大两路输入之差并抑制共模信号的放大器，是生物电采集前端的核心。'],
    fields: ['电子工程'],
    related: ['amplifier', 'common mode rejection ratio', 'reference electrode'],
    synonyms: [],
    fr: 'amplificateur différentiel',
  },
  {
    term: 'common mode rejection ratio',
    term_zh: '共模抑制比',
    definitions: ['差分放大器抑制共模信号能力的指标，数值越高抗工频干扰越强。'],
    fields: ['电子工程'],
    related: ['differential amplifier', 'amplifier'],
    synonyms: [],
    acronym: 'CMRR',
    fr: 'taux de rejet du mode commun',
  },
  {
    term: 'sampling rate',
    term_zh: '采样率',
    definitions: ['每秒对模拟信号采样的次数，脑电采集常用 250 Hz 至 1000 Hz。'],
    fields: ['信号处理'],
    related: ['data acquisition', 'filter', 'aliasing'],
    synonyms: ['sampling frequency'],
    fr: "fréquence d'échantillonnage",
  },
  {
    term: 'artifact',
    term_zh: '伪迹',
    phonetic: '/ˈɑːrtɪfækt/',
    definitions: ['记录中来自非脑源或非目标来源的干扰成分，如眼电、肌电、工频干扰与电极松动。'],
    examples: ['Ocular artifacts are the largest contamination source in scalp EEG.'],
    fields: ['信号处理', '神经科学'],
    related: ['independent component analysis', 'artifact rejection', 'filter'],
    synonyms: ['artefact'],
    fr: 'artéfact',
  },
  {
    term: 'reference electrode',
    term_zh: '参考电极',
    definitions: ['作为差分测量基准的电极，常见位置为乳突、鼻尖或平均参考。'],
    fields: ['生物医学工程'],
    related: ['electrode', 'ground electrode', 'differential amplifier'],
    synonyms: [],
    fr: 'électrode de référence',
  },
  {
    term: 'ground electrode',
    term_zh: '接地电极',
    definitions: ['为被试与采集设备提供共同参考电位、泄放共模电流的电极。'],
    fields: ['生物医学工程', '电子工程'],
    related: ['reference electrode', 'common mode rejection ratio'],
    synonyms: [],
    fr: 'électrode de masse',
  },
  {
    term: 'amplitude',
    term_zh: '幅值',
    phonetic: '/ˈæmplɪtjuːd/',
    definitions: ['信号偏离基线的幅度，脑电常用微伏为单位。'],
    fields: ['信号处理'],
    related: ['latency', 'event related potential'],
    synonyms: [],
    fr: 'amplitude',
  },
  {
    term: 'latency',
    term_zh: '潜伏期',
    phonetic: '/ˈleɪtənsi/',
    definitions: ['从刺激出现到响应波形达到峰值的时间，事件相关电位按潜伏期命名各成分。'],
    fields: ['神经科学', '信号处理'],
    related: ['event related potential', 'amplitude'],
    synonyms: [],
    fr: 'latence',
  },
  {
    term: 'event related potential',
    term_zh: '事件相关电位',
    definitions: ['与特定刺激或事件锁时的脑电平均波形，如 P300、N200 与 N400。'],
    examples: ['P300 is a positive deflection about 300 ms after a rare stimulus.'],
    fields: ['神经科学'],
    related: ['electroencephalography', 'latency', 'amplitude'],
    synonyms: [],
    acronym: 'ERP',
    fr: 'potentiel évoqué',
  },
  {
    term: 'motor imagery',
    term_zh: '运动想象',
    definitions: ['被试想象某个动作而不实际执行，表现为感觉运动节律的事件相关去同步。'],
    fields: ['神经科学'],
    related: ['brain computer interface', 'electroencephalography'],
    synonyms: [],
    fr: 'imagerie motrice',
  },
  {
    term: 'steady state visually evoked potential',
    term_zh: '稳态视觉诱发电位',
    definitions: ['由固定频率闪烁视觉刺激诱发的周期性脑电响应，频率与刺激一致。'],
    fields: ['神经科学', '信号处理'],
    related: ['event related potential', 'brain computer interface'],
    synonyms: [],
    acronym: 'SSVEP',
    fr: 'potentiel évoqué visuel stationnaire',
  },
  {
    term: 'signal to noise ratio',
    term_zh: '信噪比',
    definitions: ['有效信号功率与噪声功率之比，脑电信噪比低是解码困难的主要原因。'],
    fields: ['信号处理'],
    related: ['artifact', 'filter', 'amplifier'],
    synonyms: [],
    acronym: 'SNR',
    fr: 'rapport signal sur bruit',
  },
  {
    term: 'filter',
    term_zh: '滤波器',
    phonetic: '/ˈfɪltər/',
    definitions: ['按频率选择性通过或抑制信号成分的电路或算法。'],
    fields: ['信号处理', '电子工程'],
    related: ['bandpass filter', 'notch filter', 'artifact'],
    synonyms: [],
    fr: 'filtre',
  },
  {
    term: 'bandpass filter',
    term_zh: '带通滤波器',
    definitions: ['只保留某一频段的滤波器，脑电常用 0.5–40 Hz 或 1–30 Hz。'],
    fields: ['信号处理'],
    related: ['filter', 'notch filter'],
    synonyms: [],
    fr: 'filtre passe-bande',
  },
  {
    term: 'notch filter',
    term_zh: '陷波滤波器',
    definitions: ['抑制某一窄频段的滤波器，常用于去除 50 Hz 或 60 Hz 工频干扰。'],
    fields: ['信号处理'],
    related: ['filter', 'artifact'],
    synonyms: ['band-stop filter'],
    fr: 'filtre coupe-bande',
  },
  {
    term: 'classification accuracy',
    term_zh: '分类准确率',
    definitions: ['解码器预测正确的样本占比，是 BCI 离线评估最常用的指标。'],
    fields: ['信号处理', '软件工程'],
    related: ['brain computer interface', 'cross validation'],
    synonyms: [],
    fr: 'exactitude de classification',
  },
  {
    term: 'channel',
    term_zh: '通道',
    phonetic: '/ˈtʃænəl/',
    definitions: ['一路独立的信号采集通路，通道数决定空间分辨率。'],
    fields: ['电子工程'],
    related: ['electrode', 'data acquisition'],
    synonyms: [],
    fr: 'canal',
  },
  {
    term: 'data acquisition',
    term_zh: '数据采集',
    definitions: ['把模拟生物信号转换为数字数据并传给上位机的过程。'],
    fields: ['电子工程', '软件工程'],
    related: ['sampling rate', 'channel', 'lab streaming layer'],
    synonyms: [],
    acronym: 'DAQ',
    fr: 'acquisition de données',
  },
  {
    term: 'lab streaming layer',
    term_zh: '实验室流层',
    definitions: ['用于多模态实验数据实时同步与传输的开源中间件。'],
    fields: ['软件工程'],
    related: ['data acquisition', 'real time processing'],
    synonyms: [],
    acronym: 'LSL',
  },
  {
    term: 'electrode montage',
    term_zh: '电极布置',
    definitions: ['按标准位置与参考方式排列电极的方案，如 10-20 系统。'],
    fields: ['生物医学工程'],
    related: ['electrode', 'reference electrode', 'channel'],
    synonyms: ['electrode placement'],
    fr: "montage d'électrodes",
  },
  {
    term: 'conductive gel',
    term_zh: '导电膏',
    definitions: ['填充电极与头皮之间空隙、降低接触阻抗的导电介质。'],
    fields: ['生物医学工程'],
    related: ['wet electrode', 'impedance'],
    synonyms: ['electrode gel'],
    fr: 'gel conducteur',
  },
  {
    term: 'independent component analysis',
    term_zh: '独立成分分析',
    definitions: ['把混合信号分解为统计独立成分的盲源分离方法，常用于去除眼电与肌电伪迹。'],
    fields: ['信号处理'],
    related: ['artifact', 'electroencephalography'],
    synonyms: [],
    acronym: 'ICA',
    fr: 'analyse en composantes indépendantes',
  },
  {
    term: 'computer',
    term_zh: '计算机',
    phonetic: '/kəmˈpjuːtər/',
    definitions: ['执行程序并处理数据的通用计算设备，在脑机接口系统中承担信号解码与反馈呈现。'],
    fields: ['计算机科学'],
    related: ['brain computer interface', 'data acquisition'],
    synonyms: [],
    fr: 'ordinateur',
  },
];

const EXTRA: Seed[] = [
  {
    term: 'adaptive filtering',
    term_zh: '自适应滤波',
    definitions: ['根据信号统计特性自动调整参数的滤波方法，常用于在线伪迹去除。'],
    fields: ['信号处理'],
    related: ['filter', 'artifact'],
    synonyms: [],
    fr: 'filtrage adaptatif',
  },
  {
    term: 'baseline correction',
    term_zh: '基线校正',
    definitions: ['以刺激前一段时间的均值作为零点，消除慢漂移对分段波形的影响。'],
    fields: ['信号处理'],
    related: ['event related potential', 'epoch'],
    synonyms: [],
    fr: 'correction de ligne de base',
  },
  {
    term: 'epoch',
    term_zh: '分段',
    definitions: ['按事件锁时截取的一段数据，是事件相关电位分析的基本单位。'],
    fields: ['信号处理'],
    related: ['event related potential', 'baseline correction'],
    synonyms: ['trial segment'],
    fr: 'époque',
  },
  {
    term: 'feature extraction',
    term_zh: '特征提取',
    definitions: ['从原始信号中计算便于分类的量，如频带功率、协方差矩阵与时频特征。'],
    fields: ['信号处理'],
    related: ['classification accuracy', 'power spectral density'],
    synonyms: [],
    fr: 'extraction de caractéristiques',
  },
  {
    term: 'support vector machine',
    term_zh: '支持向量机',
    definitions: ['在特征空间寻找最大间隔超平面的监督学习分类器。'],
    fields: ['软件工程', '信号处理'],
    related: ['classification accuracy', 'cross validation'],
    synonyms: [],
    acronym: 'SVM',
    fr: 'machine à vecteurs de support',
  },
  {
    term: 'cross validation',
    term_zh: '交叉验证',
    definitions: ['把数据多次划分为训练与测试子集以评估模型泛化能力的方法。'],
    fields: ['软件工程'],
    related: ['classification accuracy', 'support vector machine'],
    synonyms: [],
    fr: 'validation croisée',
  },
  {
    term: 'power spectral density',
    term_zh: '功率谱密度',
    definitions: ['信号功率在频率上的分布，用于观察各节律频带的能量变化。'],
    fields: ['信号处理'],
    related: ['feature extraction', 'coherence'],
    synonyms: [],
    acronym: 'PSD',
    fr: 'densité spectrale de puissance',
  },
  {
    term: 'coherence',
    term_zh: '相干性',
    definitions: ['衡量两路信号在某一频率上线性相关程度的指标，用于脑区功能连接分析。'],
    fields: ['信号处理', '神经科学'],
    related: ['power spectral density', 'channel'],
    synonyms: [],
    fr: 'cohérence',
  },
  {
    term: 'firmware',
    term_zh: '固件',
    definitions: ['烧录在采集设备微控制器上的程序，负责采样、打包与无线发送。'],
    fields: ['软件工程', '电子工程'],
    related: ['data acquisition', 'real time processing'],
    synonyms: [],
    fr: 'micrologiciel',
  },
  {
    term: 'real time processing',
    term_zh: '实时处理',
    definitions: ['在数据到达后立即完成处理并给出反馈，闭环脑机接口对延迟有严格要求。'],
    fields: ['软件工程'],
    related: ['lab streaming layer', 'data acquisition'],
    synonyms: [],
    fr: 'traitement en temps réel',
  },
  {
    term: 'battery management',
    term_zh: '电池管理',
    definitions: ['对电池充放电与电量进行监测和保护的电路与策略。'],
    fields: ['电子工程'],
    related: ['firmware'],
    synonyms: [],
    fr: 'gestion de batterie',
  },
  {
    term: 'wireless link',
    term_zh: '无线链路',
    definitions: ['在采集设备与上位机之间传送数据的无线信道，如蓝牙或 Wi-Fi。'],
    fields: ['电子工程', '软件工程'],
    related: ['data acquisition', 'real time processing'],
    synonyms: [],
    fr: 'liaison sans fil',
  },
];

function toEntry(seed: Seed, weight: number): Entry {
  const zh = seed.term_zh.replace(/[；]/g, ' ');
  return {
    id: makeEntryId(PACK_ID, seed.term),
    term: seed.term,
    term_zh: seed.term_zh,
    phonetic: seed.phonetic ?? '',
    definitions: seed.definitions,
    examples: seed.examples ?? [],
    fields: seed.fields,
    related: seed.related ?? [],
    synonyms: seed.synonyms ?? [],
    aliases: {
      pinyin: pinyin(zh, { toneType: 'none', type: 'array' }).join(' '),
      initials: pinyin(zh, { pattern: 'first', toneType: 'none', type: 'array' }).join(''),
      acronym: seed.acronym ?? makeAcronym(seed.term),
      fr: seed.fr ?? '',
    },
    highlight: true,
    source: { packId: PACK_ID, packHash: '', updatedAt: UPDATED_AT },
    weight,
  };
}

/** 人工顺序按词形固定，版本之间不随数组位置漂移，否则差异统计会把未改动的词条也算成修改 */
const WEIGHTS = new Map<string, number>([
  ...BASE.map((s, i) => [s.term, i] as const),
  ...EXTRA.map((s, i) => [s.term, BASE.length + i] as const),
]);

function manifestFor(version: string, count: number, note: string): PackManifest {
  return {
    id: PACK_ID,
    name: '神经工程学术词库',
    version,
    schema_version: 1,
    entry_count: count,
    sha256: '',
    note,
    highlight_default: true,
    built_at: UPDATED_AT,
  };
}

function write(dir: string, version: string, seeds: Seed[], note: string): void {
  const entries = seeds.map((s) => toEntry(s, WEIGHTS.get(s.term) ?? 0));
  const final = writePack(dir, manifestFor(version, entries.length, note), entries);
  console.log(`[neuro] ${path.relative(APP_ROOT, dir)} v${final.version}：${final.entry_count} 条，sha256 ${final.sha256}`);
}

function main() {
  write(
    path.join(PACKS_DIR, PACK_ID),
    '1.0.0',
    BASE,
    '从本地神经工程文献整理的学术词库，含示例句、学科、关联词与法文别名；参与取词高亮',
  );

  // 差异测试包：v0.1 → v0.2 固定为 +12 / -2 / ~5
  const removedFromBase = new Set([
    'conductive gel',
    'independent component analysis',
    'electrode montage',
    'data acquisition',
    'lab streaming layer',
  ]);
  const v01 = BASE.filter((s) => !removedFromBase.has(s.term));
  const removedInV02 = new Set(['wet electrode', 'ground electrode']);
  const modifiedInV02 = new Set([
    'electrode',
    'impedance',
    'filter',
    'artifact',
    'classification accuracy',
  ]);
  const v02 = v01
    .filter((s) => !removedInV02.has(s.term))
    .map((s) =>
      modifiedInV02.has(s.term)
        ? { ...s, definitions: [...s.definitions, '（v0.2 修订）补充：与同组术语的搭配用法见关联词。'] }
        : s,
    )
    .concat(EXTRA);

  const fixtureRoot = path.join(APP_ROOT, 'tests', 'fixtures', 'packs');
  write(
    path.join(fixtureRoot, 'neuro-en-v0.1'),
    '0.1.0',
    v01,
    '差异测试包 v0.1（相对 v0.2 少 12 条、多 2 条、有 5 条内容不同）',
  );
  write(
    path.join(fixtureRoot, 'neuro-en-v0.2'),
    '0.2.0',
    v02,
    '差异测试包 v0.2（相对 v0.1 新增 12 条、删除 2 条、修改 5 条）',
  );
}

main();
