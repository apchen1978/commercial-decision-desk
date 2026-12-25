// pay-line.js: when does the buyer's money come in? One picture for the first question on the sample page.
// It restates the two recorded payment terms and what each reply would accept. It scores nothing and decides nothing.
const TEXT = {
  zh: {
    title: (a) => `這 ${a}，什麼時候進來？`,
    stops: ["下單", "出貨", "交貨", "交貨後 90 天"],
    papers: ["詢價文件", "轉介紀錄"],
    clash: "對不上",
    rest: "剩下 70%",
    when: "哪一天付？",
    slots: ["有沒有預付？", "每筆付多少？", "何時到期？"],
    wait: "等買方寫",
    cash: [
      "兩份說法不能同時成立。先選一句回覆，看看會怎麼樣。",
      "整筆錢等到最後才進來，前面都由你先墊。",
      "三格都由買方書面填好，雙方才有同一份可以核對。",
      "只有 30% 有說法。剩下的 70%，沒人說清楚哪一天付。",
    ],
  },
  en: {
    title: (a) => `When does this ${a} come in?`,
    stops: ["Order", "Shipment", "Delivery", "90 days later"],
    papers: ["Buyer’s request", "Referral note"],
    clash: "No match",
    rest: "Other 70%",
    when: "Which day?",
    slots: ["Any advance?", "Each amount?", "Each due date?"],
    wait: "Buyer to write",
    cash: [
      "Both cannot be true. Pick a reply and see where it leaves you.",
      "All of it arrives at the very end. Until then, you carry the cost.",
      "Once the buyer fills in all three, both sides can check the same paper.",
      "Only 30% has been mentioned. Nobody has said which day the other 70% is paid.",
    ],
  },
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// choice: null before a reply, then 0 accept 90 days, 1 ask for it in writing, 2 go ahead on 30%.
export function payLine({ zh, total, currency, records, choice }) {
  const x = TEXT[zh ? "zh" : "en"], money = (n) => `${currency} ${Math.round(n).toLocaleString("en-US")}`;
  const state = choice === null ? "none" : ["late", "write", "part"][choice], say = x.cash[choice === null ? 0 : choice + 1];
  return `<div class="pay" data-state="${state}">
    <div class="pay-papers">${records.map((r, i) => `<div><b>${x.papers[i]}</b><p>${esc(r)}</p></div>`).join("")}<span class="pay-clash" aria-hidden="true">${x.clash}</span></div>
    <h3>${esc(x.title(money(total)))}</h3>
    <div class="pay-stage" aria-hidden="true">
      <div class="pay-col is-all"><b>${money(total)}</b></div>
      <div class="pay-col is-advance"><b>${money(total * 0.3)}</b></div>
      <div class="pay-col is-rest"><b>${x.rest}</b><span>${x.when}</span></div>
      <div class="pay-slots">${x.slots.map((s) => `<div><b>${s}</b><span>${x.wait}</span></div>`).join("")}</div>
      <i class="pay-gap"></i>
      <ol>${x.stops.map((s) => `<li>${s}</li>`).join("")}</ol>
    </div>
    <p class="pay-say">${say}</p>
  </div>`;
}
