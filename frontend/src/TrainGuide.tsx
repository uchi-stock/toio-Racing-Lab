import InfoButton from './InfoButton'

const STEPS = [
  '設定を決めて「学習を始める」を押します。',
  '結果が出るまで、数分かかります。アプリを閉じても、学習は続きます。',
  '終わると、「学習の結果」に、固定コースのタイムが出ます。',
]

const NOTES = [
  '1日に始められる回数には、上限があります。今日の残りは、「学習を始める」のボタンに出ます。',
  '「概算」は、今の設定で学習したときの、費用と時間の目安です。費用が、かっこの中の上限を超える設定では、始められません。',
  '「続きから学習する」で選べるのは、操作のしかたが同じモデルだけです。',
]

/** 学習の手順と注意（モーダルの中身）。引き継いだ設定のモーダル（TrainImport.tsx）にも、同じものを出す */
export function TrainSteps() {
  return (
    <>
      <h3>学習の手順</h3>
      <ol>{STEPS.map((t) => <li key={t}>{t}</li>)}</ol>
      <h3>知っておくこと</h3>
      <ul>{NOTES.map((t) => <li key={t}>{t}</li>)}</ul>
    </>
  )
}

/** 見出し「学習」の横の、短い1行とℹ️。長い説明は、画面の上に常には出さず、ℹ️から開く（#337） */
export function TrainGuide() {
  return (
    <>
      <span className="info">学習の手順は、</span>
      <InfoButton label="学習の手順">
        <div className="help-body"><TrainSteps /></div>
      </InfoButton>
    </>
  )
}
