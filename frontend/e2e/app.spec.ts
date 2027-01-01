import { test as base, expect, type Page } from '@playwright/test'
import { captureScreenshot } from './screenshot'

// 手動運転の画面が、window に出している確認用のフック（src/Play.tsx）。E2Eは、これで状態を読む
type PlayState = { phase: string; vl: number; respawns: number; [key: string]: unknown }
type PlayHook = { course(): unknown; start(): void; setInput(left: number, right: number): void; state(): PlayState }
type PlayWindow = Window & { __play?: PlayHook }

// 画面のE2E（#192）。公開後の確認（scripts/e2e-hosting.js）と同じ内容を、PRの段階で、ビルド済みの画面に対して動かす。
// 画面は、スマホ幅（390px）。主要な画面は、撮影して、PRのコメントへ画像で出す（スマホで見られるように）。
// 学習・AWSには、つながない（#25）。ログインは、無効のビルドで確かめる（ログイン前の案内は、ログインが有効なときの動き）。

// エラー・取得失敗が、1つも出ていないことを、全てのテストで確かめる。Googleのボタン（iframe）は、画面を移動すると、
// 読み込みの途中で打ち切られる。これは、失敗として数えない。403などの応答と、コンソールのエラーは、失敗として数える
const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errs: string[] = []
      page.on('pageerror', (e) => errs.push(e.message))
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
      page.on('requestfailed', (r) => {
        if (!r.url().startsWith('https://accounts.google.com/gsi/button')) errs.push('取得失敗 ' + r.url())
      })
      page.on('response', (r) => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()) })
      await use(errs)
      expect(errs.filter((e) => !/favicon/.test(e)), 'エラー・取得失敗が無い').toEqual([])
    },
    { auto: true },
  ],
})

const loaded = (page: Page) =>
  page.waitForFunction(() => !/読み込み中/.test(document.querySelector('#sub')?.textContent ?? '読み込み中'))

test('プレビュー: コースとモデルを選んで再生できる', async ({ page }, testInfo) => {
  await page.goto('/?v=v5&course=fuji')
  await page.waitForFunction(() => document.querySelector('#courses button') && document.querySelectorAll('#model button').length > 1)
  expect(await page.locator('#courses button').count(), '固定コースが3本ある').toBe(3)
  expect(await page.locator('#model button').count(), 'メインのモデルが、ボタンで並ぶ').toBeGreaterThanOrEqual(2)
  const names = await page.locator('#model button').allTextContents()
  expect(names.every((n) => !/[（(]/.test(n)), 'ボタンの文字に、カッコ付きの補足が無い（#228）').toBe(true)
  expect(new Set(names).size, '同じ名前のボタンが、並ばない（基準は1種類）').toBe(names.length)
  await loaded(page)
  // 走りが決まると、自動で再生が始まる。一時停止→再開のボタンも、時間の進みで確かめる（押すと切り替わるので、押す前の状態に頼らない）
  const timeBefore = await page.textContent('#time')
  await expect.poll(() => page.textContent('#time'), { message: '自動で再生が始まり、時間が進む', timeout: 5000 }).not.toBe(timeBefore)
  await page.click('#play')
  const paused = await page.textContent('#time')
  await page.click('#play')
  await expect.poll(() => page.textContent('#time'), { message: '再開すると、時間が進む', timeout: 5000 }).not.toBe(paused)
  expect(await page.locator('#info').count(), 'コースとモデルの情報は、下に出さない').toBe(0)
  expect(await page.textContent('#version'), 'バージョンと更新日時（日本時間）が出る').toMatch(/^バージョン \S+ ／ 更新 \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(JST\)$/)
  await captureScreenshot(page, testInfo, 'preview', 'プレビュー（富士スピードウェイを再生中）')
})

test('はじめての方へ: 見出しの下にリンクがあり、押せる高さは44px以上。盤面の固定枠は、スクロールしても上端に張り付く（#682）', async ({ page }) => {
  await page.goto('/')
  await loaded(page)
  const link = page.locator('.app-head + a.app-guide')
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', 'https://github.com/uchi-stock/toio-Racing-Lab/blob/main/docs/getting-started.md')
  expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect.poll(async () => (await page.locator('.preview-sticky').boundingBox())?.y).toBe(0)
  await page.waitForLoadState('networkidle')
})

test('リンク共有: 見出しの行のボタンで、今のアドレス・コピー・QRコードが出る。外への要求は出さない（#681）', async ({ page }, testInfo) => {
  await page.goto('/?v=v5&course=fuji')
  await page.waitForFunction(() => document.querySelector('#courses button'))
  await loaded(page)
  await page.waitForLoadState('networkidle')
  const button = page.locator('.app-head #share-button')
  const box = await button.boundingBox()
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44)
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await button.click()
  const dialog = page.locator('.sheet[role=dialog]')
  await expect(dialog.locator('#share-url')).toHaveValue(page.url())
  await expect(dialog.locator('.share-qr svg')).toBeVisible()
  await captureScreenshot(page, testInfo, 'share', 'リンク共有（URLのコピーとQRコード）', { fullPage: false })
  // 文字のフォントなど、同じ配信元からの読み込みは、あってもよい
  const origin = new URL(page.url()).origin
  expect(requests.filter((u) => !u.startsWith(`${origin}/`) && !u.startsWith('data:')), '外部への要求が無い').toEqual([])
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.waitForLoadState('networkidle')
})

test('コース（鈴鹿南コース）: メインのプレビューで再生でき、A3の印刷リンクが出る。アーカイブから固定コースへ戻れる', async ({ page }, testInfo) => {
  await page.goto('/?course=suzuka-south')
  await page.waitForFunction(() => document.querySelector('#courses button') && document.querySelectorAll('#model button').length > 0)
  expect(await page.locator('#courses button').count(), 'メインは5コース（#452・#538・#614）').toBe(5)
  await expect(page.locator('#courses button[data-id="mobility-resort-motegi"]'), 'モビリティリゾートもてぎも出る（#80）').toHaveCount(1)
  await loaded(page)
  const timeBefore = await page.textContent('#time')
  await expect.poll(() => page.textContent('#time'), { message: '自動で再生が始まり、時間が進む', timeout: 5000 }).not.toBe(timeBefore)
  await captureScreenshot(page, testInfo, 'collection', 'プレビュー（コース: 鈴鹿南コース）')
  await page.click('#info-link')
  await page.waitForFunction(() => document.querySelector('#info')?.textContent?.includes('登録日時'))
  await expect(page.locator("#info a[href='print/collection/suzuka-south-a3.pdf']"), 'A3の印刷用PDFのリンクがある').toHaveCount(1)
  expect(await page.locator("#info a[href$='-a4.pdf']").count(), 'A4用のリンクは無い').toBe(0)
  await page.goto('/info.html?v=k2&course=suzuka-circuit&model=pure-pursuit')
  await page.waitForFunction(() => document.querySelector('#info')?.textContent?.includes('登録日時'))
  await expect(page.locator("#info a[href='print/collection/suzuka-circuit-a3.pdf']"), '鈴鹿サーキットのA3の印刷用PDFのリンクがある').toHaveCount(1)
  await page.goto('/info.html?v=k2&course=mobility-resort-motegi&model=pure-pursuit')
  await page.waitForFunction(() => document.querySelector('#info')?.textContent?.includes('登録日時'))
  await expect(page.locator("#info a[href='print/collection/mobility-resort-motegi-a3.pdf']"), 'モビリティリゾートもてぎのA3の印刷用PDFのリンクがある').toHaveCount(1)
  await page.goto('/?v=k2')
  await loaded(page)
  await page.waitForLoadState('networkidle')
  await page.click('#collection-link')
  await page.waitForURL(/v=v9/)
  await expect(page.locator('#courses button'), 'メインの5本に戻る').toHaveCount(5)
  await expect(page.locator('#courses button[data-id="oval"]'), 'メインにオーバルは無い（#452）').toHaveCount(0)
  await expect(page.locator('#courses button[data-id="suzuka-south"]'), '固定コースへ戻れる').toHaveCount(1)
})

test('標準のコース: 富士・鈴鹿サーキット・鈴鹿南コース・筑波サーキット・モビリティリゾートもてぎが並び、鈴鹿を選ぶと再生できる。走行制約で測り直した結果が再生できる（#339・#452・#563・#614）', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.waitForFunction(() => document.querySelectorAll('#courses button').length > 0 && document.querySelectorAll('#model button').length > 1)
  const ids = () => page.locator('#courses button').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')))
  expect(await ids()).toEqual(['fuji', 'suzuka-circuit', 'suzuka-south', 'tsukuba-circuit', 'mobility-resort-motegi'])
  const names = await page.locator('#model button').allTextContents()
  expect(new Set(names).size, '同じ名前のボタンが、並ばない').toBe(names.length)
  await page.click('#courses button[data-id="suzuka-circuit"]')
  await expect(page.locator('#sub')).toHaveText(/鈴鹿サーキット: \d+\.\d\d 秒/)
  const before = await page.textContent('#time')
  await expect.poll(() => page.textContent('#time'), { message: '自動で再生が始まり、時間が進む', timeout: 5000 }).not.toBe(before)
  await captureScreenshot(page, testInfo, 'preview-suzuka', 'プレビュー（標準の5コース。鈴鹿サーキットを再生中）')
  // 筑波サーキットもメインで選べる（#538）。計測済みのPure Pursuitで再生できる
  await page.goto('/?v=v9&course=tsukuba-circuit&model=pure-pursuit')
  await expect(page.locator('#sub')).toHaveText(/筑波サーキット: \d+\.\d\d 秒/)
  // モビリティリゾートもてぎもメインで選べる（#614）。計測済みのPure Pursuitで再生できる
  await page.goto('/?v=v9&course=mobility-resort-motegi&model=pure-pursuit')
  await expect(page.locator('#sub')).toHaveText(/モビリティリゾートもてぎ: \d+\.\d\d 秒/)
  // アーカイブ（過去のモデル）のリンクは無く、その場所に走行履歴がある（#462）
  await expect(page.locator('details.archive, #model-archive')).toHaveCount(0)
  // 下部のモード切り替えは左右スクロール可能で、初期表示はプレビュー・学習・走行履歴・手動運転のみ（#558）。
  // 公道・迷路は初期表示の外にあり、横スクロールすると出る
  const tabLabels = await page.locator('nav.tabs a').allTextContents()
  expect(tabLabels).toEqual(['プレビュー', '学習', '走行履歴', '手動運転', '公道', '迷路'])
  const tabsBox = await page.locator('nav.tabs').boundingBox()
  const playBox = await page.locator('nav.tabs a[href="play.html"]').boundingBox()
  const urbanBox = await page.locator('nav.tabs a[href="urban.html"]').boundingBox()
  expect(tabsBox && playBox && playBox.x + playBox.width <= tabsBox.x + tabsBox.width + 1).toBe(true)
  expect(tabsBox && urbanBox && urbanBox.x >= tabsBox.x + tabsBox.width - 1).toBe(true)
  await page.locator('nav.tabs').evaluate((el) => { el.scrollLeft = el.scrollWidth })
  await expect(page.locator('nav.tabs a[href="maze.html"]')).toBeInViewport()
  await expect(page.locator('#results-link')).toHaveCount(0) // 走行履歴は下部タブにあるため、プレビュー中のリンクは無い（#575）
  // モデルが無いAIは、v9から除いた（#633）。旧い版（v8）のプレビューでは、これまでどおり再生できる
  await page.goto('/?v=v8&course=suzuka-circuit&model=20261223-ppo-lookahead-speed-200k')
  await expect(page.locator('#sub')).toHaveText(/鈴鹿サーキット: \d+\.\d\d 秒/)
  await expect(page).toHaveURL(/model=20261223-ppo-lookahead-speed-200k/)
  await captureScreenshot(page, testInfo, 'preview-measured-ai', 'プレビュー（旧い版（v8）でAIを再生中）')
  await page.waitForLoadState('networkidle')
})

test('プレビュー: v9のメインのボタンは基準だけで、旧い条件（v8）の最速AIが参考として出る。v9に無いAIを指すアドレスは、基準を表示する（#438・#628・#633）', async ({ page }, testInfo) => {
  await page.goto('/')
  await loaded(page)
  // v9に計測済みのAIは無い（#633）。計測済みの基準だけが並ぶ
  await expect(page.locator('#model button:not(#fastest-ai)')).toHaveCount(2)
  await expect(page.locator('#model button[data-run="20261223-ppo-lookahead-speed-200k"]:not(#fastest-ai)')).toHaveCount(0)
  // 今の版に計測済みのAIが無い間は、旧い条件（v8）の最速AIを、参考として出す（#628）
  const reference = page.locator('#fastest-ai')
  await expect(reference).toHaveCount(1)
  await expect(reference).toHaveAttribute('data-reference', 'true')
  await expect(reference).toHaveAttribute('data-run', '20261223-ppo-lookahead-speed-200k')
  await expect(reference).toContainText('参考・旧い条件')
  await expect(page.locator('#reference-notice'), '押す前は、旧い条件の案内を出さない').toHaveCount(0)
  await reference.click()
  await expect(page.locator('#reference-notice')).toContainText('旧い条件（v8）の走行です')
  await expect(page).toHaveURL(/v=v9.*fastest=1/) // 遷移せず、版はv9のまま
  await captureScreenshot(page, testInfo, 'preview-fastest-ai', 'プレビュー（旧い条件の最速AIを再生中）')
  await page.goto('/?v=v9&course=suzuka-circuit&model=20261223-ppo-lookahead-speed-200k')
  await loaded(page)
  await expect(page).toHaveURL(/model=pure-pursuit/)
  await expect(page.locator('#unmeasured'), '「未計測」は出ない（#633）').toHaveCount(0)
  await page.waitForLoadState('networkidle')
})

test('アーカイブ: コース選択の下のリンクから移り、オーバル・教習所だけを選んで再生できる（#333・#688）', async ({ page }, testInfo) => {
  await page.goto('/')
  await loaded(page)
  await page.waitForLoadState('networkidle') // アイコンなどの読み込み中に移ると、打ち切られて、取得失敗になる
  const link = page.locator('#courses + #collection-link')
  await expect(link, 'コース選択のすぐ下に出る').toContainText('アーカイブ')
  await link.click()
  await page.waitForURL(/v=k2/)
  await expect(page.locator('#courses button')).toHaveCount(2)
  expect(await page.locator('#courses button').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')))).toEqual(['oval', 'driving-school'])
  for (const [id, label] of [['driving-school', '教習所'], ['oval', 'オーバル']]) {
    await page.click(`#courses button[data-id="${id}"]`)
    await expect(page.locator('#sub')).toHaveText(new RegExp(`${label}: \\d+\\.\\d\\d 秒`))
    const before = await page.textContent('#time')
    await expect.poll(() => page.textContent('#time'), { message: `${label}: 再生が始まり、時間が進む`, timeout: 5000 }).not.toBe(before)
    if (id === 'driving-school') await captureScreenshot(page, testInfo, 'archive', 'アーカイブ（教習所を再生中）')
  }
  // 教習所の情報は、v7のもの（印刷用PDFも、教習所のものが出る）
  await page.click('#courses button[data-id="driving-school"]')
  await expect(page.locator('#sub')).toHaveText(/教習所: \d+\.\d\d 秒/)
  await page.waitForLoadState('networkidle')
  await page.click('#info-link')
  await expect(page.locator("#info a[href='print/v6/driving-school-a3.pdf']")).toHaveCount(1)
  await page.waitForLoadState('networkidle')
  // ?v=v7 も、同じ2本（#688）
  await page.goto('/?v=v7')
  await loaded(page)
  await expect(page.locator('#courses button')).toHaveCount(2)
  await expect(page.locator('#courses button[data-id="fuji"]'), '富士は、アーカイブに無い').toHaveCount(0)
  await page.waitForLoadState('networkidle')
})

test('走行履歴: v9とコース集の統合表で、最下部の版のボタンから過去コースが見られる（#431・#439）。❓はタイトルの右隣（#432）', async ({ page }, testInfo) => {
  await page.goto('/results.html')
  await page.waitForFunction(() => document.querySelectorAll('#table tr').length > 2)
  await expect(page.locator('#ver button[data-ver="v9"]')).toHaveClass(/on/) // 版のボタンは最下部（#439）
  await expect(page.locator('#archive-link')).toHaveCount(0) // アーカイブ欄は削除（#439）
  await expect(page.locator('#table th button[data-sort-col="suzuka-circuit"]')).toHaveCount(1)
  await expect(page.locator('#table th button[data-sort-col="suzuka-south"]')).toHaveCount(1) // コース集も同じ表に
  await expect(page.locator('#table th button[data-sort-col="driving-school"]')).toHaveCount(0)
  await expect(page.locator('.results-title #help')).toHaveCount(1)
  // 現在の表は、基準などのPure Pursuit 5件だけで、「未計測」の行は無い（#633）
  await expect(page.locator('#table tr[data-run-row]')).toHaveCount(5)
  await expect(page.locator('#table')).not.toContainText('未計測')
  await expect(page.locator('#table .rank')).toHaveText(['1位', '2位', '3位', '4位', '5位'])
  await captureScreenshot(page, testInfo, 'results-v9', '走行履歴（現在の統合表）', { fullPage: false })
  // 旧い版（v8）の表は、AIを含む22件のまま（#633）
  await page.click('#ver button[data-ver="v8"]')
  await expect(page.locator('#shown-count')).toContainText('全22件中')
  await page.click('#ver button[data-ver="v7"]')
  await page.waitForFunction(() => /v=v7/.test(location.search))
  await expect(page.locator('#table th button[data-sort-col="driving-school"]')).toHaveCount(1)
  await page.waitForLoadState('networkidle') // アイコンなどの読み込み中に移ると、打ち切られて、取得失敗になる
  await page.goto('/info.html?v=v9&course=suzuka-circuit&model=pure-pursuit')
  await expect(page.locator("#info a[href='print/v8/suzuka-circuit-a3.pdf']")).toHaveCount(1)
  await page.waitForLoadState('networkidle')
})

test('情報: 選んだコース・モデルを引き継ぎ、印刷リンクと日本時間の登録日時がある', async ({ page }, testInfo) => {
  await page.goto('/?v=v5&course=fuji')
  await page.waitForFunction(() => document.querySelector('#courses button'))
  await loaded(page)
  await page.click('#info-link')
  await page.waitForFunction(() => document.querySelector('#info')?.textContent?.includes('登録日時'))
  expect(page.url(), '選択を引き継ぐ').toMatch(/info\.html\?.*course=fuji/)
  expect(await page.locator("#info a[href*='-a4.pdf']").count(), '印刷リンクがある').toBeGreaterThan(0)
  expect(await page.textContent('#info'), '登録日時は日本時間').toMatch(/登録日時\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(JST\)/)
  await expect(page.locator('.print-card'), '印刷用PDFは、コースごとのカードに並ぶ').toHaveCount(3)
  expect(await page.locator('.print-card a.btn-link').first().boundingBox().then((b) => b?.height ?? 0), '印刷のボタンは、押しやすい大きさ').toBeGreaterThanOrEqual(44)
  await captureScreenshot(page, testInfo, 'info', 'コースとモデルの情報')
  expect(await page.locator('#back').count(), '戻るリンクは無い（上のタブで戻る）').toBe(0)
  await page.click('nav.tabs a:first-child')
  await page.waitForFunction(() => document.querySelector('#courses button'))
})

test('走行履歴: 表・絞り込み・並べ替え・版の切り替え', async ({ page }, testInfo) => {
  await page.goto('/results.html?v=v5')
  await page.waitForFunction(() => document.querySelectorAll('#table tr').length > 2)
  expect(await page.locator('#table tr').count(), '表に行がある').toBeGreaterThanOrEqual(3)
  expect(await page.locator('#kind-filter button').count(), '種類の絞り込みがある').toBeGreaterThanOrEqual(2)
  expect(await page.locator('#course-filter').count(), 'コースの選択ボタンは無い（常に全コース。#236）').toBe(0)
  expect(await page.locator('#kind-filter button[data-kind=mine]').count(), 'ログイン前は、「自分の学習」は出ない（#250）').toBe(0)
  // 説明は、画面の上に常には出さず、❓のモーダルから読む（#225）
  expect(await page.locator('#verinfo, #howto').count(), '説明の文章は、画面の上に常には出さない').toBe(0)
  await page.locator('#help').click()
  const help = page.locator('.sheet[role=dialog]')
  await expect(help, '❓で、説明のモーダルが開く').toBeVisible()
  await expect(help).toContainText('この版（v5）のコース')
  await expect(help.locator('.verinfo-text'), 'この版のコースの説明が読める').toContainText('オーバル')
  await captureScreenshot(page, testInfo, 'results-help', '走行履歴（❓の説明のモーダル）', { fullPage: false })
  await expect(help, '開くと、モーダルへフォーカスが移る（このあと、Escを受け付ける）').toBeFocused()
  await page.keyboard.press('Escape')
  await expect(help, 'Escで閉じる').toBeHidden()
  await expect(page.locator('#help'), '閉じたら、❓へフォーカスが戻る').toBeFocused()
  expect(await page.locator('#table th button[data-sort-col]').count(), '見出しは、並べ替えのボタン（モデル・3コース・合計・日時）').toBe(6)
  expect(await page.locator('#runs').count(), '表の下の「詳細」の一覧は無い（#227）').toBe(0)
  const rows = () => page.locator('#table tr[data-run-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-run-row')).join(','))
  const before = await rows()
  await page.locator('#table th button[data-sort-col=name]').click()
  expect(await rows(), '見出しのタップで、並べ替えができる').not.toBe(before)
  expect(await page.locator('#table .cmp').count(), '表に「基準との差」の行は無い。モーダルの中だけ（#234）').toBe(0)
  expect(await page.locator('#table th[aria-sort=ascending]').count(), '今の列が、分かる（aria-sort）').toBe(1)
  expect(page.url(), '並べ替えが、アドレスに入る').toMatch(/sort=name&dir=asc/)
  // 名前をタップすると、詳細がモーダルで開く。閉じると、表は元の位置のまま（#227）
  await page.locator('#table a.name-link').first().click()
  const dialog = page.locator('.sheet[role=dialog]')
  await expect(dialog, '詳細がモーダルで開く').toBeVisible()
  const text = (await dialog.textContent()) ?? ''
  expect(text).toMatch(/固定コースの合計/)
  expect(text).toMatch(/コースアウト \d+回/)
  expect(text, '学習のパラメータが見られる').toContain('学習の回数')
  expect(page.url(), '開いている詳細が、アドレスに入る').toMatch(/run=/)
  await captureScreenshot(page, testInfo, 'results-detail', '走行履歴（詳細のモーダル）', { fullPage: false })
  expect(text, '基準との差が、モーダルの中に出る').toMatch(/基準との差|基準の \d/)
  await expect(dialog, '開くと、モーダルへフォーカスが移る（このあと、Escを受け付ける）').toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog, 'Escで閉じる').toBeHidden()
  await expect(page, '閉じると、run= が消える').not.toHaveURL(/run=/)
  await expect(page, '並べ替えは、残る').toHaveURL(/sort=name&dir=asc/)
  // 学習したモデルの詳細から、「この設定で学習する」で、学習画面へ（結果のidと版が、アドレスで渡る。#234）
  const ids = await page.locator('#table tr[data-run-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-run-row') ?? ''))
  const ppo = ids.find((i) => /ppo/.test(i)) ?? ''
  expect(ppo, '学習したモデルの行がある').not.toBe('')
  await page.locator(`#table tr[data-run-row="${ppo}"] a.name-link`).click()
  const trainLink = page.locator('.sheet a#train-from')
  await expect(trainLink, '「この設定で学習する」がある').toHaveText('この設定で学習する')
  await trainLink.click()
  await page.waitForURL(/train\.html\?from=.+&v=v5/)
  expect(page.url(), '結果のidが、学習画面へ渡る').toContain(`from=${encodeURIComponent(ppo)}`)
  await page.goBack() // 「戻る」で、走行履歴へ戻れる。開いていた詳細も、また開く
  await expect(dialog, '戻ると、開いていた詳細が、また開く').toBeVisible()
  await expect(dialog, '開き直したモーダルへ、フォーカスが移る（このあと、Escを受け付ける）').toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await captureScreenshot(page, testInfo, 'results', '走行履歴（表。画面の上部）', { fullPage: false })
  await page.locator('#ver button[data-ver=v2]').click()
  await page.waitForFunction(() => /v=v2/.test(location.search))
  expect(page.url(), '版を切り替えると、アドレスが変わる').toMatch(/v=v2/)
})

test('走行履歴: 旧「学習結果」のアドレスは、走行履歴へ移る', async ({ page }) => {
  await page.goto('/runs.html')
  await page.waitForURL(/results\.html/)
  expect(page.url()).toMatch(/results\.html/)
})

test('toioとの接続（確認用）: Web Bluetoothが無いブラウザ（iOS Safari相当）では、案内を出し、接続は押せない', async ({ page }, testInfo) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'bluetooth', { value: undefined, configurable: true })) // iOS Safari と同じく、Web Bluetooth が無い
  await page.goto('/toio.html')
  await page.waitForSelector('#toio-status')
  expect(((await page.locator('#toio-unsupported').textContent()) ?? '')).toContain('Bluefy')
  expect(await page.locator('#toio-connect').isDisabled(), '非対応では、接続は押せない').toBe(true)
  expect(((await page.locator('#toio-link').textContent()) ?? '')).toContain('使えません')
  await page.waitForSelector('#toio-expect') // 印刷物の確認: スタート位置の期待座標が出る（#173）
  expect(((await page.locator('#toio-expect').textContent()) ?? '')).toMatch(/^x \d+(\.\d)?・y \d+(\.\d)?・向き \d+°$/)
  await expect(page.locator('#toio-check-courses button')).toHaveCount(3)
  await page.goto('/info.html')
  await page.locator('#toio-link-info').click() // 情報の画面から、確認用の画面へ行ける
  await page.waitForURL(/toio\.html/)
  await captureScreenshot(page, testInfo, 'toio', 'toioとの接続（非対応のブラウザ）')
})

test('公道モード: ログインなしで開け、赤で待ち、青で進んで、目的地まで再生できる（#172）', async ({ page }, testInfo) => {
  await page.goto('/urban.html')
  await page.waitForSelector('#urban-summary')
  expect(((await page.locator('nav.tabs a.on').textContent()) ?? '').trim()).toBe('公道')
  await expect(page.locator('#urban-light')).toHaveText('信号: 赤') // 時刻0は、赤のはじまり
  await expect(page.locator('#urban-verdict')).toHaveText('完走（違反なし）')
  await expect(page.locator('#urban-violations')).toHaveText('0 回')
  const delay = parseFloat(((await page.locator('#urban-delay').textContent()) ?? '').replace('+', ''))
  expect(delay, '赤で待った分、信号が無い道より遅い').toBeGreaterThan(0)
  await page.locator('#urban-seek').evaluate((el) => { // 再生位置を、最後へ
    const input = el as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    set?.call(input, input.max)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect(page.locator('#urban-status')).toHaveText('目的地に着きました')
  await captureScreenshot(page, testInfo, 'urban', '公道モード（目的地に着いたところ）')
})

test('公道モード 第2弾: 十字路で、目的地を切り替えられ、どれも違反なしで着く（#172）', async ({ page }, testInfo) => {
  await page.goto('/urban.html')
  await page.waitForSelector('#cross-summary')
  await expect(page.locator('#cross-light-ew')).toHaveText('東西の信号: 赤') // 時刻0は、東西が赤・南北が青
  await expect(page.locator('#cross-light-ns')).toHaveText('南北の信号: 青')
  for (const [goal, route] of [['E', 'W → C → E'], ['N', 'W → C → N'], ['S', 'W → C → S']]) {
    await page.locator(`[data-goal="${goal}"]`).click()
    await expect(page.locator('#cross-route')).toContainText(route)
    await expect(page.locator('#cross-verdict')).toHaveText('完走（違反なし）')
    await expect(page.locator('#cross-violations')).toHaveText('0 回')
  }
  await captureScreenshot(page, testInfo, 'urban-cross', '公道モード（十字路）')
})

test('迷路モード: ログインなしで開け、条件プログラムで自動走行してゴールに着く（#429）', async ({ page }, testInfo) => {
  await page.goto('/maze.html')
  await page.waitForSelector('.maze-grid')
  expect(((await page.locator('nav.tabs a.on').textContent()) ?? '').trim()).toBe('迷路')
  await expect(page.locator('[data-pattern="stop"]').first()).toBeVisible() // 壁は止まるパターン
  await expect(page.locator('[data-pattern="straight"]').first()).toBeVisible() // 通路はまっすぐ進むパターン
  await expect(page.locator('[data-pattern="goal"]')).toHaveCount(4) // 半分ブロック2つ分×2つ分
  await page.locator('#maze-play').click()
  await expect(page.locator('#maze-result')).toContainText('ゴールに着きました', { timeout: 30_000 })
  await captureScreenshot(page, testInfo, 'maze', '迷路モード（ゴールに着いたところ）')
})

test('学習: ログイン前は、学習を始めるボタンが出ない', async ({ page }, testInfo) => {
  await page.goto('/train.html')
  await page.waitForFunction(() => document.querySelector('#login-required') || document.querySelector('#train-unavailable') || document.querySelector('#start'))
  if (await page.locator('#login-required').count()) {
    expect(await page.locator('#start').count(), 'ログイン前は、学習を始めるボタンが出ない').toBe(0)
    expect((await page.locator('#login-required').textContent()) ?? '').toContain('学習は、ログイン後に使えます')
  }
  expect(((await page.locator('.tabs a.on').textContent()) ?? '').trim(), 'タブが選ばれている').toBe('学習')
  await captureScreenshot(page, testInfo, 'train', '学習（ログイン前）')
})

test('手動運転: 操作が反映され、コースアウトでスピンして、コース上に戻る', async ({ page }, testInfo) => {
  await page.goto('/play.html')
  await page.waitForFunction(() => document.querySelector('#login-required') || (window as unknown as PlayWindow).__play?.course())
  if (await page.locator('#login-required').count()) {
    // ログインが有効なビルド（公開URL）では、ログイン前は、案内が出る。ログイン済みの状態にして、ゲームを確かめる
    expect((await page.locator('#login-required').textContent()) ?? '').toContain('手動運転は、ログイン後に使えます')
    await page.evaluate(() => localStorage.setItem('toio-session', JSON.stringify({ token: 'e2e', expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: 'google:e2e' })))
    await page.reload()
  }
  await page.waitForFunction(() => (window as unknown as PlayWindow).__play?.course())
  await page.evaluate(() => (window as unknown as { __play: PlayHook }).__play.start())
  await page.waitForFunction(() => (window as unknown as { __play: PlayHook }).__play.state().phase === 'run')
  await captureScreenshot(page, testInfo, 'play', '手動運転（スタート直後）')
  await page.evaluate(() => (window as unknown as { __play: PlayHook }).__play.setInput(1, 1))
  await page.waitForFunction(() => (window as unknown as { __play: PlayHook }).__play.state().vl > 0, null, { timeout: 5000, polling: 'raf' })
  // 直進を続けると、コースアウトする。その場でスピンし、止めておけば、コース上に戻って再開する（#51）
  await page.waitForFunction(() => (window as unknown as { __play: PlayHook }).__play.state().phase === 'spin', null, { timeout: 15000, polling: 'raf' })
  await page.evaluate(() => (window as unknown as { __play: PlayHook }).__play.setInput(0, 0))
  await page.waitForFunction(() => { const s = (window as unknown as { __play: PlayHook }).__play.state(); return s.phase === 'run' && s.respawns >= 1 }, null, { timeout: 8000, polling: 'raf' })
})

test('PWA: Service Workerとmanifestがあり、圏外でも、一度開いた画面と結果が開く', async ({ browser, baseURL, request }) => {
  const mf = await (await request.get('/manifest.webmanifest')).json()
  expect(!!mf.name && Array.isArray(mf.icons) && mf.icons.length > 0, 'manifestに名前とアイコンがある').toBe(true)
  const cfg = await (await request.get('/sw-config.js')).text()
  expect(cfg, '保存の名前が、バージョンとビルド時刻から作られる').toMatch(/"cacheVersion":\s*"\d+\.\d+\.\d+-\d{14}"/)
  // 新しい端末（保存が空）で、プレビューを開く
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const pg = await ctx.newPage()
  await pg.goto('/')
  await pg.waitForFunction(() => document.querySelector('#courses button'))
  expect(await pg.evaluate(async () => !!(await navigator.serviceWorker.ready).active), 'Service Workerが登録され、有効になる').toBe(true)
  await pg.reload() // Service Workerの制御下で読み直す（画面と結果が、保存される）
  await pg.waitForFunction(() => navigator.serviceWorker.controller && document.querySelector('#courses button'))
  // 結果（走行のデータ）の読み込みが終わってから、圏外にする。終わる前だと、保存が間に合わないことがある
  await loaded(pg)
  await ctx.setOffline(true)
  await pg.goto('/')
  await pg.waitForFunction(() => document.querySelector('#courses button.on') && !/読み込み中/.test(document.querySelector('#sub')?.textContent ?? '読み込み中'))
  await ctx.setOffline(false)
  await ctx.close()
})
