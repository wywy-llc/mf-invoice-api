import { ServiceBase, ReqMethod } from '../../src/service/service-base';
import {
  billingItemFactory,
  billingsResponseFactory,
  paginationDataFactory,
} from '../factories';
import {
  stubUrlFetch,
  stubUrlFetchJson,
  stubUrlFetchPages,
  makeHttpResponse,
} from '../helpers/gas-mock';

/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P1|maskSearchQuery|q・partner_name・document_number・tagsと、名前の似たpartner_id・statusが同じURLに並ぶ|前者の値だけを伏せ、後者は残す|q・partner_name・document_number・tagsの値だけを伏せ、partner_id・statusの値はRequest URLのログに残す|
|P2|isRetryableStatus|応答コード429・499・500・599・600|429と500〜599だけを取り直す|429と500〜599の応答だけを取り直し、499と600の応答は取り直さずに例外にする|
|P2|fetchAllPagesWithRangeのconcurrency|1と0|1は受け、0は拒む|concurrencyに1を渡すと1ページずつfetchAllし、0だと"concurrency must be an integer of 1 or more."エラー|
|P2|fetchAllPagesWithRangeのmaxRetries|-1と1.5|拒む|maxRetriesが負数か小数だと、"maxRetries must be an integer of 0 or more."エラー|
|P2|fetchAllPagesWithRangeのmaxRetries|0|取り直さずに例外|maxRetriesに0を渡すと、429のページを取り直さずに例外にする|
|P3|fetchAllPagesWithRangeのoptions|null|既定値で取得する|optionsにnullを渡すと、既定の並列数3でfetchAllする|
|P3|1ページ目の応答|本文がJSONのnull|総ページ数なしの例外|1ページ目の本文がnullだと、TypeErrorでなく"Unexpected list response: pagination.total_pages is missing."エラー|
|P3|2ページ目以降の応答|本文がnullかdataを欠く|dataなしの例外|2ページ目の本文がnullかdataを欠くと、"Unexpected list response: data is not an array."エラー|
|P3|Retry-After|5|5000ミリ秒待つ|Retry-Afterが5秒の429だと、取り直しの前に5000ミリ秒待つ|
|P3|Retry-After|小文字のheader名で7|7000ミリ秒待つ|小文字のretry-afterが7秒の429だと、取り直しの前に7000ミリ秒待つ|
|P3|Retry-After|0|既定の待ち|Retry-Afterが0秒の429だと、既定の1000ミリ秒待つ|
|P3|Retry-After|HTTP日付の形|既定の待ち|Retry-Afterが秒数でない429だと、既定の1000ミリ秒待つ|
|P3|Retry-After|600|上限で止める|Retry-Afterが60秒を超える429だと、上限の60000ミリ秒待つ|
|P3|Retry-After|2回目の取り直しの前に1(既定の2000より短い)|既定の2000ミリ秒待つ|Retry-Afterが既定の待ち時間より短いと、既定の待ち時間を待つ|
|P4|processWithRetry|2ページ目が取り直しても503|ページ番号とURLを足した例外|2ページ目が取り直しても503のままだと、ページ番号とクエリを除いたURLを含む"Request Failed !!"エラー|
*/

describe('ServiceBase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('constructor', () => {
    it('getAccessToken関数を指定すると、インスタンスが生成される', () => {
      expect(() => new ServiceBase(() => 'token_1')).not.toThrow();
    });

    it('getAccessTokenが関数でないと、"accessToken is required."エラー', () => {
      expect(
        () => new ServiceBase(undefined as unknown as () => string)
      ).toThrow('accessToken is required.');
    });
  });

  describe('getHeaders', () => {
    it('accessTokenを含むBearer認証ヘッダーを返す', () => {
      const service = new ServiceBase(() => 'token_1');
      expect(service.getHeaders()).toEqual({
        accept: 'application/json',
        Authorization: 'Bearer token_1',
      });
    });

    it('呼び出すたびにgetAccessTokenを呼び出し、最新の戻り値をBearerに反映する', () => {
      // モック: 呼び出しごとに異なるトークンを返すgetAccessToken(リフレッシュ後の挙動を模す)
      const tokens = ['token_1', 'token_2'];
      const getAccessToken = vi.fn(() => tokens.shift() as string);
      const service = new ServiceBase(getAccessToken);

      // 検証: 2回のgetHeaders()呼び出しがそれぞれ都度取得した値を反映する
      expect(service.getHeaders().Authorization).toBe('Bearer token_1');
      expect(service.getHeaders().Authorization).toBe('Bearer token_2');
      expect(getAccessToken).toHaveBeenCalledTimes(2);
    });
  });

  describe('fetch', () => {
    it('GETメソッドで呼び出すと、payloadとcontentTypeを付与せずUrlFetchAppを呼ぶ', () => {
      const fetchMock = stubUrlFetchJson({});
      const service = new ServiceBase(() => 'token_1');

      service.fetch('https://example.com', ReqMethod.get);

      expect(fetchMock).toHaveBeenCalledWith('https://example.com', {
        method: 'get',
        muteHttpExceptions: true,
        headers: service.getHeaders(),
      });
    });

    it('POSTメソッドかつpayloadを指定すると、payloadとcontentTypeを付与する', () => {
      const fetchMock = stubUrlFetchJson({});
      const service = new ServiceBase(() => 'token_1');

      service.fetch('https://example.com', ReqMethod.post, '{"a":1}');

      expect(fetchMock).toHaveBeenCalledWith('https://example.com', {
        method: 'post',
        muteHttpExceptions: true,
        headers: service.getHeaders(),
        payload: '{"a":1}',
        contentType: 'application/json',
      });
    });

    it('POSTメソッドでもpayloadが空文字だと、payloadとcontentTypeを付与しない', () => {
      const fetchMock = stubUrlFetchJson({});
      const service = new ServiceBase(() => 'token_1');

      service.fetch('https://example.com', ReqMethod.post);

      expect(fetchMock).toHaveBeenCalledWith('https://example.com', {
        method: 'post',
        muteHttpExceptions: true,
        headers: service.getHeaders(),
      });
    });

    it('PUTメソッドかつpayloadを指定すると、payloadとcontentTypeを付与する', () => {
      const fetchMock = stubUrlFetchJson({});
      const service = new ServiceBase(() => 'token_1');

      service.fetch('https://example.com', ReqMethod.put, '{"a":1}');

      expect(fetchMock).toHaveBeenCalledWith('https://example.com', {
        method: 'put',
        muteHttpExceptions: true,
        headers: service.getHeaders(),
        payload: '{"a":1}',
        contentType: 'application/json',
      });
    });

    it('DELETEメソッドでpayloadを指定しても、payloadとcontentTypeを付与しない', () => {
      const fetchMock = stubUrlFetchJson({});
      const service = new ServiceBase(() => 'token_1');

      service.fetch('https://example.com', ReqMethod.delete, '{"a":1}');

      expect(fetchMock).toHaveBeenCalledWith('https://example.com', {
        method: 'delete',
        muteHttpExceptions: true,
        headers: service.getHeaders(),
      });
    });

    it('UrlFetchAppが返したレスポンスをそのまま返す', () => {
      stubUrlFetch(200, 'body');
      const service = new ServiceBase(() => 'token_1');

      const res = service.fetch('https://example.com', ReqMethod.get);

      expect(res.getResponseCode()).toBe(200);
      expect(res.getContentText()).toBe('body');
    });
  });

  describe('processResponse', () => {
    it('レスポンスコード200かつJSONボディの場合、パース済みオブジェクトを返す', () => {
      const service = new ServiceBase(() => 'token_1');
      const res = makeHttpResponse(200, JSON.stringify({ id: 'billing_1' }));

      expect(service.processResponse(res)).toEqual({ id: 'billing_1' });
    });

    it('レスポンスコード201かつJSONボディの場合、パース済みオブジェクトを返す', () => {
      const service = new ServiceBase(() => 'token_1');
      const res = makeHttpResponse(201, JSON.stringify({ id: 'billing_1' }));

      expect(service.processResponse(res)).toEqual({ id: 'billing_1' });
    });

    it('レスポンスコード204かつ空ボディの場合、trueを返す', () => {
      const service = new ServiceBase(() => 'token_1');
      const res = makeHttpResponse(204, '');

      expect(service.processResponse(res)).toBe(true);
    });

    it('レスポンスコード200でもボディが空文字の場合、trueを返す', () => {
      const service = new ServiceBase(() => 'token_1');
      const res = makeHttpResponse(200, '');

      expect(service.processResponse(res)).toBe(true);
    });

    it('レスポンスコードが400以上の場合、コードとボディを含むエラーをthrowする', () => {
      const service = new ServiceBase(() => 'token_1');
      const res = makeHttpResponse(404, 'Not Found');

      expect(() => service.processResponse(res)).toThrow(
        'Request Failed !!. 404: Not Found'
      );
    });

    it('レスポンスコードが500の場合、コードとボディを含むエラーをthrowする', () => {
      const service = new ServiceBase(() => 'token_1');
      const res = makeHttpResponse(500, 'Internal Server Error');

      expect(() => service.processResponse(res)).toThrow(
        'Request Failed !!. 500: Internal Server Error'
      );
    });

    it('レスポンスコード200でもボディが不正なJSONの場合、コードとボディを含む明示的なエラーをthrowする', () => {
      const service = new ServiceBase(() => 'token_1');
      const res = makeHttpResponse(200, '<html>Not JSON</html>');

      expect(() => service.processResponse(res)).toThrow(
        'Response body is not valid JSON !!. 200: <html>Not JSON</html>'
      );
    });
  });

  describe('Request URLのログ', () => {
    const url = 'https://example.com/quotes';
    let infoSpy: ReturnType<typeof vi.spyOn>;
    let originalEnabled: boolean;

    beforeEach(() => {
      // モック: 送信前のRequest URLログを受けるconsole.infoと、成功を返すUrlFetchApp
      infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
      stubUrlFetchJson({});
      originalEnabled = ServiceBase.requestLogEnabled;
    });

    afterEach(() => {
      ServiceBase.requestLogEnabled = originalEnabled;
      infoSpy.mockRestore();
    });

    it('requestLogEnabledが有効な時だけ、検索語を伏せたRequest URLを送信前にログへ出力する', () => {
      const service = new ServiceBase(() => 'token_1');

      ServiceBase.requestLogEnabled = true;
      service.fetch(`${url}?page=1&q=secret&per_page=10`, ReqMethod.get);
      const enabledLogs = infoSpy.mock.calls.map((args: unknown[]) => args[0]);
      infoSpy.mockClear();
      ServiceBase.requestLogEnabled = false;
      service.fetch(`${url}?page=1&q=secret&per_page=10`, ReqMethod.get);

      // 1. 有効時は検索語を伏せたURLを1行だけ出力する
      expect(enabledLogs).toEqual([
        `Request URL: get ${url}?page=1&q=***&per_page=10`,
      ]);
      // 2. 無効時は出力しない
      expect(infoSpy).not.toHaveBeenCalled();
    });

    it('q・partner_name・document_number・tagsの値だけを伏せ、partner_id・statusの値はRequest URLのログに残す', () => {
      const service = new ServiceBase(() => 'token_1');
      ServiceBase.requestLogEnabled = true;

      service.fetch(
        `${url}?page=1&q=secret&partner_id=partner_1&document_number=QT-001&status=draft&partner_name=%E5%8F%96%E5%BC%95%E5%85%88&tags=vip`,
        ReqMethod.get
      );

      // 検証: 利用者の入力である絞込の値は伏せ、IDと状態の値は追跡のために残す
      expect(infoSpy.mock.calls).toEqual([
        [
          `Request URL: get ${url}?page=1&q=***&partner_id=partner_1&document_number=***&status=draft&partner_name=***&tags=***`,
        ],
      ]);
    });
  });

  describe('fetchAllPagesWithRange', () => {
    const LIST_URL = 'https://example.com/billings';
    // テストデータ: total_pages件のページを持つ一覧の1ページ分の応答(ページごとに別の請求書を1件持つ)
    const buildPage = (totalPages: number) =>
      billingsResponseFactory.build({
        data: billingItemFactory.buildList(1),
        pagination: paginationDataFactory.build({ total_pages: totalPages }),
      });
    const ok = (page: MfInvoiceApi.BillingsResponse) =>
      makeHttpResponse(200, JSON.stringify(page));
    const failed = (code: number, body: string) =>
      `Request Failed !!. ${code}: ${body} (page 2: ${LIST_URL})`;

    class ExposedService extends ServiceBase {
      fetchAllPages(options?: MfInvoiceApi.FetchAllPagesOptions | null) {
        return this.fetchAllPagesWithRange<MfInvoiceApi.BillingItem>(
          LIST_URL,
          '2024-06-01',
          '2024-06-30',
          'secret-name',
          100,
          'billing_date',
          undefined,
          options
        );
      }
    }
    let service: ExposedService;

    beforeEach(() => {
      service = new ExposedService(() => 'token_1');
    });

    describe('正常系', () => {
      it('optionsにnullを渡すと、既定の並列数3でfetchAllする', () => {
        // テストデータ: 4ページの一覧の各ページ応答
        const pages = Array.from({ length: 4 }, () => buildPage(4));

        // モック: fetchが1ページ目、1回のfetchAllが2〜4ページ目を返す
        const { fetchAllMock } = stubUrlFetchPages(
          [ok(pages[0])],
          [[ok(pages[1]), ok(pages[2]), ok(pages[3])]]
        );

        // 実行+検証
        // 1. 4ページ分のdataがページ順に連結される
        expect(service.fetchAllPages(null)).toEqual(pages.flatMap(p => p.data));
        // 2. 既定の並列数3で、2〜4ページ目を1回のfetchAllで送る
        expect(
          fetchAllMock.mock.calls.map(([requests]) => requests.length)
        ).toEqual([3]);
      });

      it('concurrencyに1を渡すと1ページずつfetchAllし、0だと"concurrency must be an integer of 1 or more."エラー', () => {
        // テストデータ: 3ページの一覧の各ページ応答
        const pages = Array.from({ length: 3 }, () => buildPage(3));

        // モック: fetchが1ページ目、fetchAllが2ページ目・3ページ目を1件ずつ返す
        const { fetchAllMock } = stubUrlFetchPages(
          [ok(pages[0])],
          [[ok(pages[1])], [ok(pages[2])]]
        );

        // 実行+検証
        // 1. 並列数の下限1は受け付け、1ページずつ2回fetchAllする
        expect(service.fetchAllPages({ concurrency: 1 })).toEqual(
          pages.flatMap(p => p.data)
        );
        expect(
          fetchAllMock.mock.calls.map(([requests]) => requests.length)
        ).toEqual([1, 1]);
        // 2. 下限を下回る0は拒む
        expect(() => service.fetchAllPages({ concurrency: 0 })).toThrow(
          'concurrency must be an integer of 1 or more.'
        );
      });

      it('requestLogEnabledが有効だと、fetchAllで送る2ページ目以降も含め全ページ分のRequest URLをログに出力する', () => {
        // テストデータ: 3ページの一覧の各ページ応答
        const pages = Array.from({ length: 3 }, () => buildPage(3));
        const originalEnabled = ServiceBase.requestLogEnabled;
        // モック: Request URLのログを受けるconsole.info
        const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
        const loggedPages = (enabled: boolean) => {
          ServiceBase.requestLogEnabled = enabled;
          stubUrlFetchPages([ok(pages[0])], [[ok(pages[1]), ok(pages[2])]]);
          infoSpy.mockClear();
          service.fetchAllPages();
          return infoSpy.mock.calls
            .map(args => String(args[0]))
            .filter(message => message.startsWith('Request URL: '))
            .map(message => /[?&]page=([0-9]+)/.exec(message)?.[1]);
        };
        try {
          // 検証: 有効時は1〜3ページ目のURLを出力し、無効時は出力しない
          expect(loggedPages(true)).toEqual(['1', '2', '3']);
          expect(loggedPages(false)).toEqual([]);
        } finally {
          ServiceBase.requestLogEnabled = originalEnabled;
          infoSpy.mockRestore();
        }
      });

      it('取り直すたびに、回数・上限・応答コード・クエリを除いたURLを含む警告ログを出力する', () => {
        // テストデータ: 2ページの一覧の各ページ応答
        const pages = [buildPage(2), buildPage(2)];
        // モック: 2ページ目はfetchAllで429、1回目の取り直しで503、2回目の取り直しで成功する
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        stubUrlFetchPages(
          [ok(pages[0]), makeHttpResponse(503, 'down'), ok(pages[1])],
          [[makeHttpResponse(429, 'busy')]]
        );
        try {
          // 実行+検証
          // 1. 取り直した2ページ目を含めて連結される
          expect(service.fetchAllPages({ maxRetries: 2 })).toEqual(
            pages.flatMap(p => p.data)
          );
          // 2. 取り直しごとに回数・上限・応答コード・URLを警告する
          expect(warnSpy.mock.calls).toEqual([
            [`Retry 1/2 after 429: ${LIST_URL}`],
            [`Retry 2/2 after 503: ${LIST_URL}`],
          ]);
        } finally {
          warnSpy.mockRestore();
        }
      });

      it('429の応答にRetry-Afterが無いと、n回目の取り直しの前に1000ミリ秒のn倍待つ', () => {
        // テストデータ: 2ページの一覧の各ページ応答
        const pages = [buildPage(2), buildPage(2)];
        // モック: 2ページ目はfetchAllで429、1回目の取り直しで503、2回目の取り直しで成功する
        const { sleepMock } = stubUrlFetchPages(
          [ok(pages[0]), makeHttpResponse(503, 'down'), ok(pages[1])],
          [[makeHttpResponse(429, 'busy')]]
        );

        // 実行+検証: 待ち時間は1回目が1000ミリ秒、2回目が2000ミリ秒
        expect(service.fetchAllPages()).toEqual(pages.flatMap(p => p.data));
        expect(sleepMock.mock.calls).toEqual([[1000], [2000]]);
      });

      it('Retry-Afterが既定の待ち時間より短いと、既定の待ち時間を待つ', () => {
        // テストデータ: 2ページの一覧の各ページ応答
        const pages = [buildPage(2), buildPage(2)];
        // モック: 2ページ目はfetchAllで429、1回目の取り直しでRetry-After: 1の429、2回目の取り直しで成功する
        const { sleepMock } = stubUrlFetchPages(
          [
            ok(pages[0]),
            makeHttpResponse(429, 'busy', { 'Retry-After': '1' }),
            ok(pages[1]),
          ],
          [[makeHttpResponse(429, 'busy')]]
        );

        // 実行+検証: 2回目の前は、Retry-Afterの1000ミリ秒より長い既定の2000ミリ秒を待つ(待ちを短くしない)
        expect(service.fetchAllPages()).toEqual(pages.flatMap(p => p.data));
        expect(sleepMock.mock.calls).toEqual([[1000], [2000]]);
      });

      it.each<{
        title: string;
        headers: Record<string, string>;
        waitMs: number;
      }>([
        {
          title: 'Retry-Afterが5秒の429だと、取り直しの前に5000ミリ秒待つ',
          headers: { 'Retry-After': '5' },
          waitMs: 5000,
        },
        {
          title:
            '小文字のretry-afterが7秒の429だと、取り直しの前に7000ミリ秒待つ',
          headers: { 'retry-after': '7' },
          waitMs: 7000,
        },
        {
          title: 'Retry-Afterが0秒の429だと、既定の1000ミリ秒待つ',
          headers: { 'Retry-After': '0' },
          waitMs: 1000,
        },
        {
          title: 'Retry-Afterが秒数でない429だと、既定の1000ミリ秒待つ',
          headers: { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' },
          waitMs: 1000,
        },
        {
          title: 'Retry-Afterが60秒を超える429だと、上限の60000ミリ秒待つ',
          headers: { 'Retry-After': '600' },
          waitMs: 60000,
        },
      ])('$title', ({ headers, waitMs }) => {
        // テストデータ: 2ページの一覧の各ページ応答
        const pages = [buildPage(2), buildPage(2)];
        // モック: 2ページ目はfetchAllでRetry-After付きの429を返し、取り直しのfetchで成功する
        const { sleepMock } = stubUrlFetchPages(
          [ok(pages[0]), ok(pages[1])],
          [[makeHttpResponse(429, 'busy', headers)]]
        );

        // 実行+検証: 取り直しは成功し、待ち時間はRetry-Afterに従う
        expect(service.fetchAllPages()).toEqual(pages.flatMap(p => p.data));
        expect(sleepMock.mock.calls).toEqual([[waitMs]]);
      });
    });

    describe('異常系', () => {
      it('429と500〜599の応答だけを取り直し、499と600の応答は取り直さずに例外にする', () => {
        // テストデータ: 2ページの一覧の各ページ応答
        const pages = [buildPage(2), buildPage(2)];
        const outcomes = [429, 499, 500, 599, 600].map(code => {
          // モック: 2ページ目はfetchAllでcodeを返し、取り直しのfetchで成功する
          const { sleepMock } = stubUrlFetchPages(
            [ok(pages[0]), ok(pages[1])],
            [[makeHttpResponse(code, 'body')]]
          );
          let result: MfInvoiceApi.BillingItem[] | undefined;
          let error: string | undefined;
          try {
            result = service.fetchAllPages();
          } catch (e) {
            error = e instanceof Error ? e.message : String(e);
          }
          return { code, retried: sleepMock.mock.calls.length, result, error };
        });

        // 検証: 境界の内側(429・500・599)だけを1回取り直し、外側(499・600)は例外にする
        const all = pages.flatMap(p => p.data);
        expect(outcomes).toEqual([
          { code: 429, retried: 1, result: all, error: undefined },
          {
            code: 499,
            retried: 0,
            result: undefined,
            error: failed(499, 'body'),
          },
          { code: 500, retried: 1, result: all, error: undefined },
          { code: 599, retried: 1, result: all, error: undefined },
          {
            code: 600,
            retried: 0,
            result: undefined,
            error: failed(600, 'body'),
          },
        ]);
      });

      it('maxRetriesが負数か小数だと、"maxRetries must be an integer of 0 or more."エラー', () => {
        // モック: 1ページだけの一覧を返す(検査で止まるため呼ばれない想定)
        stubUrlFetchPages([ok(buildPage(1))]);

        expect(() => service.fetchAllPages({ maxRetries: -1 })).toThrow(
          'maxRetries must be an integer of 0 or more.'
        );
        expect(() => service.fetchAllPages({ maxRetries: 1.5 })).toThrow(
          'maxRetries must be an integer of 0 or more.'
        );
      });

      it('maxRetriesに0を渡すと、429のページを取り直さずに例外にする', () => {
        // モック: 2ページ目はfetchAllで429を返す
        const { fetchMock, sleepMock } = stubUrlFetchPages(
          [ok(buildPage(2))],
          [[makeHttpResponse(429, 'busy')]]
        );

        // 実行+検証
        // 1. 上限0なので取り直さずに例外にする
        expect(() => service.fetchAllPages({ maxRetries: 0 })).toThrow(
          new Error(failed(429, 'busy'))
        );
        // 2. 待たず、1ページ目の1回しかfetchしない
        expect(sleepMock).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      it('2ページ目が取り直しても503のままだと、ページ番号とクエリを除いたURLを含む"Request Failed !!"エラー', () => {
        // モック: 2ページ目はfetchAllと1回の取り直しのどちらも503を返す
        const unavailable = makeHttpResponse(503, 'down');
        stubUrlFetchPages([ok(buildPage(2)), unavailable], [[unavailable]]);

        // 検証: どのページで落ちたかを例外の文言から読める
        expect(() => service.fetchAllPages({ maxRetries: 1 })).toThrow(
          new Error(failed(503, 'down'))
        );
      });

      it('1ページ目の本文がnullだと、TypeErrorでなく"Unexpected list response: pagination.total_pages is missing."エラー', () => {
        // モック: 1ページ目の本文がJSONのnull
        stubUrlFetchPages([makeHttpResponse(200, 'null')]);

        expect(() => service.fetchAllPages()).toThrow(
          new Error(
            `Unexpected list response: pagination.total_pages is missing. ${LIST_URL}`
          )
        );
      });

      it('2ページ目の本文がnullかdataを欠くと、"Unexpected list response: data is not an array."エラー', () => {
        // テストデータ: dataを欠く2ページ目の応答
        const noData = JSON.stringify(buildPage(2), (key, value) =>
          key === 'data' ? undefined : value
        );
        const fetchPage2 = (body: string) => {
          // モック: 1ページ目は正しい応答、2ページ目はbodyを返す
          stubUrlFetchPages(
            [ok(buildPage(2))],
            [[makeHttpResponse(200, body)]]
          );
          return service.fetchAllPages();
        };
        const expected = new Error(
          `Unexpected list response: data is not an array. ${LIST_URL}`
        );

        expect(() => fetchPage2('null')).toThrow(expected);
        expect(() => fetchPage2(noData)).toThrow(expected);
      });
    });
  });
});
