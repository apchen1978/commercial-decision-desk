import { evaluateDecision } from './decision-engine.js'

// A proposed payment schedule never supplies evidence or clears a buyer check.
export function assessOrder(order) {
  const pending = order.payment === 'pending'
  const result = evaluateDecision({
    dimensions: {categoryFit:{value:'UNKNOWN'}, buyerFit:{value:'UNKNOWN'}, evidenceQuality:{value:'UNKNOWN'}},
    commercialTerms:{status:'INCOMPLETE'},
    unknowns:[{id:'buyer-approval',blocksPursue:true}],
    paymentEvents:[], synthetic:true,
    quoteBasesComparable:false
  })
  const reason = order.qty < order.moq ? 'minimum' :
    order.sales < order.cost ? 'price' : pending ? 'terms' :
    order.payment === 'advance' ? 'deposit' : 'credit'
  return {decision:result.recommended,reason}
}
