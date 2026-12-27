import { assessOrder } from './sg-model.js'

function render(o,t) {
  const result = assessOrder(o)
  const actions = {
    minimum:t('先問工廠能否接小單，請它重報單價。','Ask the factory to confirm a small lot and reprice it.'),
    price:t('請業務重談單價或數量，再核對買方付款書面。','Renegotiate price or volume, then get the payment schedule in writing.'),
    terms:t('請買方授權人書面確認訂金比例及尾款到期日。','Ask the authorized buyer to confirm the deposit and balance due date in writing.'),
    deposit:t('請財務核對訂金入帳，出貨前確認尾款。','Have finance verify the deposit and collect the balance before shipping.'),
    credit:t('請財務先核對授信額度、到期日與收款保障。','Ask finance to verify the credit limit, due date and payment security.')
  }
  byId('result').textContent = t('暫緩接單，先補證據','Hold the order for evidence')
  byId('why').textContent = actions[result.reason]
  byId('action').textContent = t('買方授權、交期和收款保障仍須核實。','Verify buyer authority, delivery and payment security.')
  return result
}
const station = 'https://paulstradecraft.com'
const byId = id => document.getElementById(id)
const usd = n => (n<0?'−':'')+'US$'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})

window.addEventListener('message', event => {
  if(event.origin !== station || event.source !== parent || parent === window) return
  const o = event.data
  if(o?.type !== 'sg.v1.preview' || o.tool !== 'desk' ||
     !['pending','advance','net30','net90'].includes(o.payment) ||
     ![o.price,o.qty,o.moq,o.cost,o.sales,o.goods,o.shipDays,o.arrivalDays].every(n=>Number.isFinite(n)&&n>=0) ||
     !Number.isSafeInteger(o.qty) || o.qty<1 || o.price<=0 || o.goods>o.cost || o.arrivalDays<o.shipDays) return
  document.documentElement.lang = o.en ? 'en' : 'zh-Hant'
  const t = (zh,en) => o.en ? en : zh
  byId('source').textContent = t('訂單金額 ','Order value ') + usd(o.sales) + t(' · 已列成本 ',' · Listed costs ') + usd(o.cost)
  const value = render(o,t)
  parent.postMessage({type:'sg.v1.result',tool:o.tool,seq:o.seq,value,height:document.querySelector('main').offsetHeight},station)
})
