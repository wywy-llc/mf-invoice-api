/**
 * Copyright 2026 wywy LLC and contributors
 */
declare namespace MfInvoiceApi {
  interface QuoteService extends ServiceBase {
    baseUrl: string;
    /**
     * 見積書一覧の取得
     * @param {string} from 検索範囲_開始日
     * @param {string} to 検索範囲_終了日
     * @param {string} query 検索文字列(URLエンコード済みの文字列を渡しても二重エンコードしない。
     * ただし`50%20OFF`のようにエンコード形式と一致する生文字列は誤判定するため、`%`は`%25`にエスケープして渡す)
     * @param {number} page ページ番号
     * @param {number} perPage 1ページあたりのデータ数
     * @param {QuoteRangeKey} rangeKey 検索範囲_キー
     * - quote_date: 見積日
     * - expired_date: 有効期限
     * - created_at: 作成日
     * - updated_at: 更新日
     * @param {MfInvoiceApi.QuoteListFilters} filters 取引先ID・見積書番号・ステータス・取引先名・タグでの絞込(queryを指定した場合はこれらは検索に使用されない)
     * @returns {MfInvoiceApi.QuotesResponse} 見積書レスポンス
     */
    getQuotes(
      from: string,
      to: string,
      query?: string,
      page?: number,
      perPage?: number,
      rangeKey?: QuoteRangeKey,
      filters?: MfInvoiceApi.QuoteListFilters
    ): MfInvoiceApi.QuotesResponse;
    /**
     * 見積書一覧の全ページ取得
     * 1ページ目でtotal_pagesを得て、2ページ目以降をoptions.concurrency件ずつUrlFetchApp.fetchAllで並列に取得し、
     * ページ順にdataを連結して返す。429・5xxのページはそのページだけを逐次に取り直す(最大options.maxRetries回)。
     * @param {string} from 検索範囲_開始日
     * @param {string} to 検索範囲_終了日
     * @param {string} query 検索文字列(getQuotesと同じ扱い)
     * @param {number} perPage 1ページあたりのデータ数
     * @param {QuoteRangeKey} rangeKey 検索範囲_キー
     * @param {MfInvoiceApi.QuoteListFilters} filters 取引先ID等での絞込(getQuotesと同じ扱い)
     * @param {MfInvoiceApi.FetchAllPagesOptions} options 並列数(concurrency、既定3)・取り直し回数(maxRetries、既定3)
     * @returns {MfInvoiceApi.Quote[]} 全ページの見積書をページ順に連結した配列
     */
    getAllQuotes(
      from: string,
      to: string,
      query?: string,
      perPage?: number,
      rangeKey?: QuoteRangeKey,
      filters?: MfInvoiceApi.QuoteListFilters,
      options?: MfInvoiceApi.FetchAllPagesOptions
    ): MfInvoiceApi.Quote[];
    /**
     * 見積書の作成
     * @param {MfInvoiceApi.QuoteReqBody} quoteReqBody 見積書リクエストボディ
     * @returns {MfInvoiceApi.Quote} 見積書
     */
    createNew(quoteReqBody: MfInvoiceApi.QuoteReqBody): MfInvoiceApi.Quote;
    /**
     * 見積書の取得
     * @param {string} quoteId 見積書ID
     * @returns {MfInvoiceApi.Quote} 見積書
     */
    getQuote(quoteId: string): MfInvoiceApi.Quote;
    /**
     * 見積書の更新
     * @param {string} quoteId 見積書ID
     * @param {MfInvoiceApi.QuoteReqBody} quoteReqBody 見積書リクエストボディ
     * @returns {MfInvoiceApi.Quote} 見積書
     */
    updateQuote(
      quoteId: string,
      quoteReqBody: MfInvoiceApi.QuoteReqBody
    ): MfInvoiceApi.Quote;
    /**
     * 見積書の削除
     * @param {string} quoteId 見積書ID
     * @returns {boolean} 削除成功時はtrue
     */
    deleteQuote(quoteId: string): boolean;
    /**
     * 見積書に紐づく品目一覧の取得
     * @param {string} quoteId 見積書ID
     * @returns {MfInvoiceApi.QuoteItemResponse} 見積書品目レスポンス
     */
    getQuoteItems(quoteId: string): MfInvoiceApi.QuoteItemResponse;
    /**
     * 見積書に紐づく品目を取得
     * @param {string} quoteId 見積書ID
     * @param {string} itemId 品目ID
     * @returns {MfInvoiceApi.Item} 品目
     */
    getQuoteItem(quoteId: string, itemId: string): MfInvoiceApi.Item;
    /**
     * 見積書に品目を追加
     * @param {string} quoteId 見積書ID
     * @param {MfInvoiceApi.QuoteItemReqBody} quoteItemReqBody 見積書品目リクエストボディ(item_idまたはnameのいずれかが必須)
     * @returns {boolean} 成功時はtrue
     */
    attachQuoteItem(
      quoteId: string,
      quoteItemReqBody: MfInvoiceApi.QuoteItemReqBody
    ): boolean;
    /**
     * 見積書に紐づく品目を削除
     * @param {string} quoteId 見積書ID
     * @param {string} itemId 品目ID
     * @returns {boolean} 削除成功時はtrue
     */
    deleteQuoteItem(quoteId: string, itemId: string): boolean;
    /**
     * 見積書の郵送依頼
     * @param {string} quoteId 見積書ID
     * @returns {boolean} 郵送依頼成功時はtrue
     */
    applyToPostQuote(quoteId: string): boolean;
    /**
     * 見積書の郵送キャンセル
     * @param {string} quoteId 見積書ID
     * @returns {boolean} 郵送キャンセル成功時はtrue
     */
    cancelPostQuote(quoteId: string): boolean;
    /**
     * 見積書の受注ステータス更新
     * 注意: spec上、このPUTリクエストのenumは数値文字列('-1'〜'2')だが、
     * Quoteレスポンスの order_status は別表記(語形: failure/default/not_received/received)になっている
     * (仕様側の request/response enum不一致。本メソッドの送信値はrequest契約に準拠)
     * @param {string} quoteId 見積書ID
     * @param {MfInvoiceApi.OrderStatus} status 受注ステータス
     */
    updateOrderStatus(
      quoteId: string,
      orderStatus: MfInvoiceApi.OrderStatus
    ): boolean;
    /**
     * 見積書を請求書に変換
     * @param {string} quoteId 見積書ID
     * @returns {MfInvoiceApi.Billing} 請求書
     */
    convertQuoteToBilling(quoteId: string): MfInvoiceApi.Billing;
  }
}
