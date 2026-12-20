/**
 * Copyright 2026 wywy LLC and contributors
 */
/**
 * 入金ステータス
 */
export const PaymentStatus = {
  default: '0', // 未設定
  not_payment: '1', // 未入金
  completed: '2', // 入金済
  unpaid: '3', // 未払い
  transferred: '4', // 振込済
} as const;

export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

/**
 * 受注ステータス
 */
export const OrderStatus = {
  failure: '-1', // 失注
  default: '0', // 未設定
  not_received: '1', // 未受注
  received: '2', // 受注済
} as const;

export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

/**
 * 請求の期間絞込対象
 */
export const BillingRangeKey = {
  billing_date: 'billing_date', // 請求日
  due_date: 'due_date', // 支払期日
  sales_date: 'sales_date', // 売上計上日
  created_at: 'created_at', // 作成日
  updated_at: 'updated_at', // 更新日
} as const;

export type BillingRangeKey =
  (typeof BillingRangeKey)[keyof typeof BillingRangeKey];

/**
 * 見積の期間絞込対象
 */
export const QuoteRangeKey = {
  quote_date: 'quote_date', // 見積日
  expired_date: 'expired_date', // 有効期限
  created_at: 'created_at', // 作成日
  updated_at: 'updated_at', // 更新日
} as const;

export type QuoteRangeKey = (typeof QuoteRangeKey)[keyof typeof QuoteRangeKey];

/**
 * 税率
 */
export const Excise = {
  untaxable: 'untaxable', // 不課税
  non_taxable: 'non_taxable', // 非課税
  tax_exemption: 'tax_exemption', // 免税
  five_percent: 'five_percent', // 5%
  eight_percent: 'eight_percent', // 8%
  eight_percent_as_reduced_tax_rate: 'eight_percent_as_reduced_tax_rate', // 8%(軽減税率)
  ten_percent: 'ten_percent', // 10%
} as const;

export type Excise = (typeof Excise)[keyof typeof Excise];

export const ReqMethod = {
  get: 'get',
  post: 'post',
  put: 'put',
  delete: 'delete',
} as const;

export type ReqMethod = (typeof ReqMethod)[keyof typeof ReqMethod];

/**
 * サービスの基底クラス
 */
export class ServiceBase {
  /**
   * APIのベースURL
   */
  static readonly API_BASE_URL = 'https://invoice.moneyforward.com/api/v3';

  /**
   * リクエストURLを実行ログへ出力するかどうか(既定は出力する)。
   * getAll()のようなページング処理ではリクエスト数だけログが増えるため、
   * MfInvoiceApi.setRequestLogEnabled()で利用者側から抑止できるようにしている。
   */
  static requestLogEnabled: boolean = true;

  /**
   * encodeURIComponentの出力形式(unreserved文字と%XX列のみ)。
   * これに合致しない文字列は、区切り文字などの生文字を含むためエンコード済みではないと判定する。
   */
  private static readonly ENCODED_QUERY_PATTERN =
    /^(?:[A-Za-z0-9\-_.!~*'()]|%[0-9A-Fa-f]{2})*$/;

  /**
   * 実行ログで値を伏せるクエリパラメータ(検索語のqと、見積書一覧の絞込のpartner_name・document_number・tags)。
   * 各種ID(partner_id)と状態(status)は追跡のために残す。
   */
  private static readonly MASKED_QUERY_PATTERN =
    /([?&](?:q|partner_name|document_number|tags)=)[^&]+/g;

  /**
   * 実行ログ用にURLの検索語・絞込の値を伏せ字へ置き換える。
   * これらは利用者が入力した内容そのもので、取引先名や金額を含みうるため、
   * リクエストの追跡に必要なURLの骨格だけを残して実行ログへ出力する。
   *
   * @param reqUrl リクエストURL
   * @returns 検索語・絞込の値を伏せ字にしたURL
   */
  private static maskSearchQuery(reqUrl: string): string {
    return reqUrl.replace(ServiceBase.MASKED_QUERY_PATTERN, '$1***');
  }

  /**
   * 全ページ取得で1回のfetchAllにまとめる(同時に送る)リクエスト数の既定値。
   * MFの公式ガイドの目安「エンドポイントごとに1秒3回まで」に近づけるため3にしている。
   * バッチの間に待ちは入れないので毎秒の回数は保証せず、目安を超えて返る429は取り直しで吸収する。
   */
  static readonly DEFAULT_FETCH_ALL_CONCURRENCY = 3;

  /**
   * 全ページ取得で429・5xxになったページを取り直す回数の既定値
   */
  static readonly DEFAULT_FETCH_ALL_MAX_RETRIES = 3;

  /**
   * 取り直しの待ち時間の単位(ミリ秒)。n回目の取り直しの前に n × この値だけ待つ
   */
  private static readonly RETRY_WAIT_MS = 1000;

  /**
   * 応答のRetry-Afterに従って待つ時間の上限(ミリ秒)。
   * GASの実行時間の上限(6分)の中で取り直しを続けられるよう、長いRetry-Afterでもここで頭打ちにする
   */
  private static readonly MAX_RETRY_WAIT_MS = 60000;

  /**
   * 取り直しで回復しうる応答コードかどうか(429 Too Many Requests と 5xx)
   * @param responseCode 応答コード
   */
  private static isRetryableStatus(responseCode: number): boolean {
    return responseCode === 429 || (responseCode >= 500 && responseCode <= 599);
  }

  /**
   * 送信前のリクエストURLを実行ログへ出力する(requestLogEnabledが有効な時のみ)
   * - 認証情報はヘッダー側のため、このログには出力されない
   * - 利用者の入力そのものである検索語・絞込の値はマスクする(各種IDはログに残る)
   * @param method リクエストメソッド
   * @param reqUrl リクエストURL
   */
  private static logRequestUrl(method: string, reqUrl: string): void {
    if (ServiceBase.requestLogEnabled) {
      console.info(
        `Request URL: ${method} ${ServiceBase.maskSearchQuery(reqUrl)}`
      );
    }
  }

  /**
   * アクセストークンを取得する関数。リクエストの都度呼び出すことで、
   * OAuth2ライブラリ側の有効期限チェック・自動リフレッシュに追従させる。
   */
  private getAccessToken: () => string;

  /**
   *  コンストラクタ
   * @param getAccessToken アクセストークンを取得する関数
   */
  constructor(getAccessToken: () => string) {
    if (typeof getAccessToken !== 'function') {
      throw new Error('accessToken is required.');
    }
    this.getAccessToken = getAccessToken;
  }

  /**
   * リクエストを送信する
   * @param reqUrl リクエストURL
   * @param method リクエストメソッド
   * @param payload リクエストボディ
   * @returns
   */
  fetch(
    reqUrl: string,
    method: GoogleAppsScript.URL_Fetch.HttpMethod,
    payload: string = ''
  ) {
    const options: GoogleAppsScript.URL_Fetch.URLFetchRequestOptions = {
      method: method,
      muteHttpExceptions: true,
      headers: this.getHeaders(),
    };
    if ((method === 'post' || method === 'put') && payload) {
      options.payload = payload;
      options.contentType = 'application/json';
    }
    // GASの実行ログから実際のリクエスト内容を追跡できるようにする
    // (ログ量が問題になる利用者はrequestLogEnabledで抑止できる)
    ServiceBase.logRequestUrl(method, reqUrl);
    const res = UrlFetchApp.fetch(reqUrl, options);
    if (res.getResponseCode() >= 400) {
      // 失敗の事実とパスのみ記録する
      // (クエリ込みの全体は、有効時のみ出力される送信前のRequest URLログ側にある)
      console.error(`Request failed: ${method} ${reqUrl.split('?')[0]}`);
    }
    return res;
  }

  /**
   * レスポンスを処理する
   * @param res レスポンス
   * @returns レスポンスのオブジェクト
   */
  processResponse(res: GoogleAppsScript.URL_Fetch.HTTPResponse) {
    if (
      res.getResponseCode() === 200 ||
      res.getResponseCode() === 201 ||
      res.getResponseCode() === 204
    ) {
      console.info('Request success.');
      const contentText = res.getContentText();
      if (contentText) {
        try {
          return JSON.parse(contentText);
        } catch {
          throw new Error(
            `Response body is not valid JSON !!. ${res.getResponseCode()}: ${contentText}`
          );
        }
      }
      return true;
    } else {
      console.error('Request failed.');
      throw new Error(
        `Request Failed !!. ${res.getResponseCode()}: ${res.getContentText()}`
      );
    }
  }
  /**
   * 認証情報を含んだリクエストヘッダーを取得する。
   * @returns リクエストヘッダー
   */
  getHeaders(): GoogleAppsScript.URL_Fetch.HttpHeaders {
    return {
      accept: 'application/json',
      Authorization: 'Bearer ' + this.getAccessToken(),
    };
  }

  /**
   * リクエストを送信し、レスポンスを処理した結果を返す。
   * 各サービスで重複していた「fetch → processResponse」の定型パターンを集約したヘルパー
   * @param reqUrl リクエストURL
   * @param method リクエストメソッド
   * @param payload リクエストボディ
   * @returns レスポンスを処理した結果
   */
  protected request<T>(
    reqUrl: string,
    method: GoogleAppsScript.URL_Fetch.HttpMethod,
    payload?: string
  ): T {
    const res = this.fetch(reqUrl, method, payload);
    return this.processResponse(res) as T;
  }

  /**
   * 検索文字列をURLエンコードする。エンコード済みの文字列はそのまま返す。
   *
   * 生の文字列を渡す利用者と、旧実装(エンコードせずURLへ埋め込んでいた頃)に合わせて
   * 呼び出し側でエンコード済みの文字列を渡す利用者の双方を壊さないための互換措置。
   * - 判定条件: エンコード形式に合致し、かつデコードで値が変わる場合のみエンコード済みとみなす
   * - 形式判定が必要な理由: `a%3Db&c=1` のように区切り文字の生文字が混じる文字列をそのまま送ると、
   *   `&c=1` が独立したクエリパラメータとして解釈されURL構造が壊れる
   * - 残る制約: `50%20OFF` のようにエンコード形式と一致する生文字列は誤判定する
   * - 回避策: 生文字列として検索する場合は `%` を `%25` にエスケープして渡す
   *
   * @param query 検索文字列
   * @returns URLエンコード済みの検索文字列
   */
  protected encodeSearchQuery(query: string): string {
    if (ServiceBase.ENCODED_QUERY_PATTERN.test(query)) {
      try {
        if (decodeURIComponent(query) !== query) {
          return query;
        }
      } catch {
        // 単独サロゲート等、形式は正しくてもデコードできない文字列は通常どおりエンコードする
      }
    }
    return encodeURIComponent(query);
  }

  /**
   * 値が空でないクエリパラメータのみをURLに付与する
   * @param reqUrl 元のリクエストURL
   * @param query 付与するクエリ(値が空の場合は付与しない)
   * @returns クエリを付与したURL
   */
  protected appendQuery(
    reqUrl: string,
    query: Record<string, string | undefined>
  ): string {
    let result = reqUrl;
    for (const [key, value] of Object.entries(query)) {
      if (value) {
        result += `&${key}=${encodeURIComponent(value)}`;
      }
    }
    return result;
  }

  /**
   * 期間・検索文字列・ページングで絞り込む一覧取得リクエストを送信する
   * (billing/quoteのgetBillings・getQuotesで共通の実装)
   * @param baseUrl リソースのベースURL
   * @param from 検索範囲_開始日
   * @param to 検索範囲_終了日
   * @param query 検索文字列(URLエンコード済みの文字列を渡しても二重エンコードしない。
   * ただし`50%20OFF`のようにエンコード形式と一致する生文字列は誤判定するため、`%`は`%25`にエスケープして渡す)
   * @param page ページ番号
   * @param perPage 1ページあたりの件数
   * @param rangeKey 検索範囲キー
   * @param extraQuery 追加の絞込クエリ(値が空の場合は付与しない)
   * @returns レスポンスを処理した結果
   */
  protected fetchListWithRange<T>(
    baseUrl: string,
    from: string,
    to: string,
    query: string,
    page: number,
    perPage: number,
    rangeKey: string,
    extraQuery?: Record<string, string | undefined>
  ): T {
    const reqUrl = this.buildListWithRangeUrl(
      baseUrl,
      from,
      to,
      query,
      page,
      perPage,
      rangeKey,
      extraQuery
    );
    return this.request<T>(reqUrl, ReqMethod.get);
  }

  /**
   * 期間・検索文字列・ページングで絞り込む一覧取得のリクエストURLを組み立てる
   * (fetchListWithRangeとfetchAllPagesWithRangeで共通)
   * @param baseUrl リソースのベースURL
   * @param from 検索範囲_開始日
   * @param to 検索範囲_終了日
   * @param query 検索文字列(encodeSearchQueryで二重エンコードを避ける)
   * @param page ページ番号
   * @param perPage 1ページあたりの件数
   * @param rangeKey 検索範囲キー
   * @param extraQuery 追加の絞込クエリ(値が空の場合は付与しない)
   * @returns リクエストURL
   */
  protected buildListWithRangeUrl(
    baseUrl: string,
    from: string,
    to: string,
    query: string,
    page: number,
    perPage: number,
    rangeKey: string,
    extraQuery?: Record<string, string | undefined>
  ): string {
    return this.appendQuery(
      `${baseUrl}?page=${page}&per_page=${perPage}&range_key=${rangeKey}&from=${encodeURIComponent(
        from
      )}&to=${encodeURIComponent(to)}&q=${this.encodeSearchQuery(query)}`,
      extraQuery ?? {}
    );
  }

  /**
   * 期間・検索文字列で絞り込む一覧の全ページを取得し、ページ順にdataを連結して返す
   * (billing/quoteのgetAllBillings・getAllQuotesで共通の実装)
   *
   * 1ページ目を取得してtotal_pagesを得た後、2ページ目以降をconcurrency件ずつ
   * UrlFetchApp.fetchAllで並列に取得する。
   * - 429・5xxのページは、そのページだけを逐次に取り直す(待ち時間を挟み、最大maxRetries回)
   * - 1ページの待ちは最大で60秒 × maxRetriesになり、合計がGASの実行時間の上限(6分)を超えうるので、maxRetriesを大きくする時は注意する
   * - それ以外の4xx、および取り直しても429・5xxのままのページは、processResponseの例外の文言に
   *   ページ番号とURL(クエリを除く)を足して投げる
   * - ページ数に上限は設けない(全件を返す契約のため)。ページ数が多いとGASの実行時間の上限(6分)に
   *   当たりうるので、呼び出し側で期間を分けて呼ぶ
   * @param baseUrl リソースのベースURL
   * @param from 検索範囲_開始日
   * @param to 検索範囲_終了日
   * @param query 検索文字列
   * @param perPage 1ページあたりの件数
   * @param rangeKey 検索範囲キー
   * @param extraQuery 追加の絞込クエリ(値が空の場合は付与しない)
   * @param options 並列数・取り直し回数(省略・nullの時は既定値)
   * @returns 全ページのdataをページ順に連結した配列
   */
  protected fetchAllPagesWithRange<E>(
    baseUrl: string,
    from: string,
    to: string,
    query: string,
    perPage: number,
    rangeKey: string,
    extraQuery?: Record<string, string | undefined>,
    options?: MfInvoiceApi.FetchAllPagesOptions | null
  ): E[] {
    // GASの利用者はJavaScriptから呼ぶため、filtersと同じくnullも省略と同じに扱う
    const opts = options ?? {};
    const concurrency =
      opts.concurrency ?? ServiceBase.DEFAULT_FETCH_ALL_CONCURRENCY;
    const maxRetries =
      opts.maxRetries ?? ServiceBase.DEFAULT_FETCH_ALL_MAX_RETRIES;
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new Error('concurrency must be an integer of 1 or more.');
    }
    if (!Number.isInteger(maxRetries) || maxRetries < 0) {
      throw new Error('maxRetries must be an integer of 0 or more.');
    }
    // processResponseは空本文の時にtrueを返すため、trueも型に含める
    type ListResponse =
      { data: E[]; pagination: MfInvoiceApi.PaginationData } | true;
    const urlOf = (page: number) =>
      this.buildListWithRangeUrl(
        baseUrl,
        from,
        to,
        query,
        page,
        perPage,
        rangeKey,
        extraQuery
      );

    const firstUrl = urlOf(1);
    const first = this.processWithRetry<ListResponse>(
      this.fetch(firstUrl, ReqMethod.get),
      firstUrl,
      1,
      maxRetries
    );
    // 空本文やpaginationの欠けを黙って1ページ分の結果にせず、例外で知らせる
    if (first === true || !Number.isInteger(first?.pagination?.total_pages)) {
      throw new Error(
        `Unexpected list response: pagination.total_pages is missing. ${firstUrl.split('?')[0]}`
      );
    }
    const pages: E[][] = [ServiceBase.listData(first, firstUrl)];
    const totalPages = first.pagination.total_pages;

    for (let start = 2; start <= totalPages; start += concurrency) {
      const pageNumbers: number[] = [];
      for (
        let page = start;
        page < start + concurrency && page <= totalPages;
        page++
      ) {
        pageNumbers.push(page);
      }
      const urls = pageNumbers.map(urlOf);
      // 認証ヘッダーはバッチごとに1回取り、fetchAllの全リクエストで共有する
      // (アクセストークンの期限切れにはバッチ単位で追従する。取り直しのfetchは都度取る)
      const headers = this.getHeaders();
      const requests: GoogleAppsScript.URL_Fetch.URLFetchRequest[] = urls.map(
        url => {
          ServiceBase.logRequestUrl(ReqMethod.get, url);
          return {
            url,
            method: ReqMethod.get,
            muteHttpExceptions: true,
            headers,
          };
        }
      );
      const responses = UrlFetchApp.fetchAll(requests);
      responses.forEach((res, i) => {
        pages.push(
          ServiceBase.listData(
            this.processWithRetry<ListResponse>(
              res,
              urls[i],
              pageNumbers[i],
              maxRetries
            ),
            urls[i]
          )
        );
      });
    }
    return ([] as E[]).concat(...pages);
  }

  /**
   * 一覧の応答からdataを取り出す。dataが配列でない応答(空本文など)は例外にする
   * @param res processResponseの結果
   * @param reqUrl リクエストURL(エラーメッセージ用)
   * @returns 応答のdata
   */
  private static listData<E>(res: { data: E[] } | true, reqUrl: string): E[] {
    if (res === true || !Array.isArray(res?.data)) {
      throw new Error(
        `Unexpected list response: data is not an array. ${reqUrl.split('?')[0]}`
      );
    }
    return res.data;
  }

  /**
   * n回目の取り直しの前に待つ時間(ミリ秒)を返す。
   * 既定は n × RETRY_WAIT_MS で、応答のRetry-Afterが正の秒数で既定より長ければその秒数を待つ(MAX_RETRY_WAIT_MSで頭打ち)。
   * 既定より短いRetry-Afterでは待ちを短くしない(取り直しの間隔を回数に応じて広げる既定の振る舞いを保つため)。
   * HTTP日付の形のRetry-Afterは扱わず、既定の待ち時間にする
   * @param res 取り直す前の応答
   * @param attempt 何回目の取り直しか(1始まり)
   * @returns 待ち時間(ミリ秒)
   */
  private static retryWaitMs(
    res: GoogleAppsScript.URL_Fetch.HTTPResponse,
    attempt: number
  ): number {
    const fallback = ServiceBase.RETRY_WAIT_MS * attempt;
    // header名の大文字小文字は応答によって揺れるため、小文字にして探す
    const headers: [string, unknown][] = Object.entries(res.getHeaders());
    const retryAfter = headers.find(
      ([name]) => name.toLowerCase() === 'retry-after'
    )?.[1];
    if (typeof retryAfter !== 'string' || !/^\d+$/.test(retryAfter.trim())) {
      return fallback;
    }
    const seconds = Number(retryAfter.trim());
    if (seconds <= 0) {
      return fallback;
    }
    return Math.max(
      fallback,
      Math.min(seconds * 1000, ServiceBase.MAX_RETRY_WAIT_MS)
    );
  }

  /**
   * GETの応答が429・5xxの間は待ち時間を挟んで同じURLを逐次に取り直し、最後の応答をprocessResponseで処理する。
   * 処理が例外になった時は、どのページで落ちたかが分かるよう文言にページ番号とURL(クエリを除く)を足して投げる
   * (fetchAllで取ったページはfetch()を通らず、Request failedのログが出ないため)
   * @param res 最初の応答
   * @param reqUrl 取り直すリクエストURL
   * @param page ページ番号(例外の文言用)
   * @param maxRetries 取り直しの上限回数
   * @returns レスポンスを処理した結果
   */
  private processWithRetry<T>(
    res: GoogleAppsScript.URL_Fetch.HTTPResponse,
    reqUrl: string,
    page: number,
    maxRetries: number
  ): T {
    let current = res;
    for (
      let attempt = 1;
      attempt <= maxRetries &&
      ServiceBase.isRetryableStatus(current.getResponseCode());
      attempt++
    ) {
      console.warn(
        `Retry ${attempt}/${maxRetries} after ${current.getResponseCode()}: ${reqUrl.split('?')[0]}`
      );
      Utilities.sleep(ServiceBase.retryWaitMs(current, attempt));
      current = this.fetch(reqUrl, ReqMethod.get);
    }
    try {
      return this.processResponse(current) as T;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // tsconfigのlibがes2020でErrorのcause引数を型に持たないため、元の例外の文言を引き継いで投げ直す
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`${message} (page ${page}: ${reqUrl.split('?')[0]})`);
    }
  }
}
