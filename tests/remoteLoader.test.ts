import {
  Fetcher,
  LIMITS,
  RemoteConfig,
  SHORT_CODE_ALPHABET,
  buildRequest,
  isValidShortCode,
  loadRemoteBoard,
  normalizeShortCode,
  validateRemoteBoard,
} from '../Assets/SolderSight/logic/remoteLoader';

function makeBoard(n: number, padsEach = 2): Record<string, unknown> {
  const components = [];
  for (let i = 0; i < n; i++) {
    const pads = [];
    for (let j = 0; j < padsEach; j++) {
      pads.push({ id: String(j + 1), u: 0.5, v: 0.5, w_mm: 1, h_mm: 1 });
    }
    components.push({
      ref: `R${i}`,
      value: '1k',
      footprint: 'R_0603',
      type: 'res_0603',
      group: 0,
      center: { u: 0.5, v: 0.5 },
      rotation: 0,
      pads,
    });
  }
  return {
    board: { width_mm: 40, height_mm: 30, x_min: 0, x_max: 40, y_min: 0, y_max: 30 },
    side: 'B.Cu',
    components,
  };
}

const sbCfg: RemoteConfig = {
  provider: 'supabase',
  baseUrl: 'https://example.supabase.co/',
  anonKey: 'test-key',
  urlTemplate: '',
};
const httpsCfg: RemoteConfig = {
  provider: 'https',
  baseUrl: '',
  anonKey: '',
  urlTemplate: 'https://example.com/b/{code}.json',
};

function fetcherOf(status: number, body: string): { f: Fetcher; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    f: {
      get: async (url) => {
        calls.push(url);
        return { status, body };
      },
    },
  };
}

describe('短码', () => {
  test('校验与规范化', () => {
    expect(isValidShortCode('DEMK23')).toBe(true);
    // 规范中的 DEMO23 含字符集之外的 O，按字符集规则为非法
    expect(isValidShortCode('DEMO23')).toBe(false);
    expect(isValidShortCode('DEMO2')).toBe(false);
    expect(isValidShortCode('DEMO0I')).toBe(false);
    expect(isValidShortCode('demo23')).toBe(false);
    expect(normalizeShortCode(' de mk\t23\n')).toBe('DEMK23');
    expect(isValidShortCode(normalizeShortCode('ßßßßßß'))).toBe(false);
    expect(SHORT_CODE_ALPHABET.length).toBe(32);
  });
});

describe('buildRequest', () => {
  test('supabase', () => {
    const r = buildRequest(sbCfg, 'DEMK23');
    expect(r.url).toBe('https://example.supabase.co/rest/v1/boards?code=eq.DEMK23&select=board_json');
    expect(r.headers.apikey).toBe('test-key');
    expect(r.headers.Authorization).toBe('Bearer test-key');
  });
  test('https 模板', () => {
    expect(buildRequest(httpsCfg, 'DEMK23').url).toBe('https://example.com/b/DEMK23.json');
  });
  test('非法短码与非 https 抛错', () => {
    expect(() => buildRequest(sbCfg, 'bad')).toThrow();
    expect(() => buildRequest({ ...httpsCfg, urlTemplate: 'http://x/{code}' }, 'DEMK23')).toThrow();
  });
});

describe('validateRemoteBoard', () => {
  test('合法板子通过', () => {
    expect(validateRemoteBoard(JSON.stringify(makeBoard(3))).ok).toBe(true);
  });
  test('乱码、超限、含网络名失败', () => {
    expect(validateRemoteBoard('not json').ok).toBe(false);
    expect(validateRemoteBoard(JSON.stringify(makeBoard(LIMITS.maxComponents + 1, 1))).ok).toBe(false);
    expect(validateRemoteBoard(JSON.stringify(makeBoard(500, 9))).ok).toBe(false); // 4500 焊盘
    expect(validateRemoteBoard(JSON.stringify(makeBoard(500, 8))).ok).toBe(true); // 4000 焊盘
    expect(validateRemoteBoard(' '.repeat(LIMITS.maxBytes + 1)).ok).toBe(false);
    const withNet = { ...makeBoard(1), net: 'GND' };
    expect(validateRemoteBoard(JSON.stringify(withNet)).ok).toBe(false);
  });
});

describe('loadRemoteBoard', () => {
  test('supabase 成功', async () => {
    const { f, calls } = fetcherOf(200, JSON.stringify([{ board_json: makeBoard(2) }]));
    const r = await loadRemoteBoard(sbCfg, 'DEMK23', f);
    expect(r.ok).toBe(true);
    expect(calls.length).toBe(1);
  });
  test('https 成功', async () => {
    const { f } = fetcherOf(200, JSON.stringify(makeBoard(2)));
    expect((await loadRemoteBoard(httpsCfg, 'DEMK23', f)).ok).toBe(true);
  });
  test('非法短码不发请求', async () => {
    const { f, calls } = fetcherOf(200, '{}');
    expect((await loadRemoteBoard(sbCfg, 'abc', f)).ok).toBe(false);
    expect(calls.length).toBe(0);
  });
  test('未配置、404、空数组、网络抛错均返回 ok:false 且不抛出', async () => {
    const ok200 = fetcherOf(200, '[]').f;
    expect((await loadRemoteBoard(null, 'DEMK23', ok200)).ok).toBe(false);
    expect((await loadRemoteBoard(sbCfg, 'DEMK23', fetcherOf(404, '').f)).ok).toBe(false);
    expect((await loadRemoteBoard(sbCfg, 'DEMK23', ok200)).ok).toBe(false);
    const thrower: Fetcher = { get: () => Promise.reject(new Error('timeout')) };
    const sync: Fetcher = {
      get: () => {
        throw new Error('sync');
      },
    };
    const logs: string[] = [];
    expect((await loadRemoteBoard(sbCfg, 'DEMK23', thrower, (m) => logs.push(m))).ok).toBe(false);
    expect((await loadRemoteBoard(sbCfg, 'DEMK23', sync)).ok).toBe(false);
    expect(logs.length).toBe(1);
    expect(logs.join('')).not.toContain('test-key');
  });
});
