const key = "commercial-desk.sample-outcome.v1";
const moves = ["written", "hold", "accepted"];
export const outcomes = ["amended", "unresolved", "withdrawn"];

export function validReview(record) {
  return moves.includes(record?.move) && outcomes.includes(record?.outcome);
}

export function mountOutcome(panel, zh, recommendation) {
  const t = (cn, en) => zh ? cn : en;
  const next = {
    amended: t("請財務重算帳期與收款保障，再請生產確認數量、交期，交負責人核准。", "Ask finance to reassess the payment timeline and security. Confirm quantity and delivery with production, then seek approval."),
    unresolved: t("請買方授權人提供同一份書面付款條件，寫清預付比例、尾款與起算日。", "Ask an authorized buyer representative for one written schedule covering the advance, balance and due-date trigger."),
    withdrawn: t("向業務確認撤案原因與重啟條件，結案留檔。", "Ask sales why the deal closed and what would justify reopening it. Record the answer.")
  };
  const result = {
    amended: t("買方交回簽署版：預付 30%，尾款交貨後 90 天到期。", "The buyer returned a signed revision: 30% advance, with the balance due 90 days after delivery."),
    unresolved: t("買方再次催確認。詢價文件和口頭說法仍對不上。", "The buyer asked again for confirmation. The request and the verbal terms still conflict."),
    withdrawn: t("買方書面撤回詢價，未形成訂單。", "The buyer withdrew the request in writing. No order resulted.")
  };
  const actions = [
    t("先索取書面付款條件", "Request written payment terms"),
    t("暫停處理，等負責人覆核", "Pause for the decision-maker"),
    t("證據未齊就先答應", "Agree before checking the evidence")
  ];
  let previous;
  try { previous = JSON.parse(localStorage.getItem(key)); } catch {}
  panel.innerHTML = `<p data-reminder hidden></p><details><summary>${t("結案回顧｜當初先查付款，後來怎麼樣？","Deal review · What happened after we checked payment?")}</summary>
    <p class="outcome-label">${t("示範資料 · 模擬結果","Sample data · Simulated outcomes")}</p>
    <div class="outcome-grid">
      <section><h3>${t("當時怎麼判斷","Original assessment")}</h3><strong></strong>
        <p>${t("詢價文件寫交貨後 90 天，轉介說法提到預付 30%。先核對付款，再談承諾。","The request stated 90 days after delivery. The referral mentioned a 30% advance. Verify payment before committing.")}</p>
        <label>${t("當時採取的做法","Action taken")}<select data-move>${moves.map((m,i)=>`<option value="${m}">${actions[i]}</option>`).join("")}</select></label>
      </section>
      <section><h3>${t("後來發生什麼","What happened next")}</h3>
        <label>${t("試選一個結果","Try an outcome")}<select data-outcome>
          <option value="amended">${t("收到簽署版","Signed revision received")}</option>
          <option value="unresolved">${t("付款仍談不攏","Payment still unresolved")}</option>
          <option value="withdrawn">${t("買方撤回詢價","Buyer withdrew the request")}</option></select></label>
        <p data-result></p><p data-reading></p>
      </section>
    </div>
    <div class="outcome-next"><h3>${t("下一筆先做什麼？","What should you do next time?")}</h3>
      <p data-next></p><button type="button" data-save>${t("已覆核，保留提醒","Reviewed · Save reminder")}</button>
      <button type="button" data-remove>${t("移除提醒","Remove reminder")}</button>
      <p data-status role="status"></p>
      <small>${t("僅保存此示範案的最近一次覆核，留在這個瀏覽器。正式承諾仍須核對證據與授權。","Keeps the latest reviewed example in this browser. Verify evidence and obtain approval before committing.")}</small>
    </div></details>`;
  const get = s => panel.querySelector(s);
  get("strong").textContent = recommendation;
  const move = get("[data-move]"), outcome = get("[data-outcome]");
  if (validReview(previous)) ({move: move.value, outcome: outcome.value} = previous);
  function refresh() {
    get("[data-result]").textContent = result[outcome.value];
    const finding = {
      amended: t("新版釐清了付款，但接單前仍需核對數量、交期與收款保障。","The revision clarifies payment. Verify quantity, delivery and payment security before accepting."),
      unresolved: t("催覆沒有解除付款衝突。先核對條件，才有共同的報價依據。","The follow-up leaves the conflict unresolved. Get matching terms before quoting."),
      withdrawn: t("本案未成交。撤案紀錄不足以判定買方撤回的原因。","The deal did not close. The withdrawal alone does not establish why the buyer pulled out.")
    };
    const early = move.value === "accepted"
      ? t("當時就答應，會把未確認的付款條件當成承諾。","Agreeing early would have committed to unverified terms. ")
      : "";
    get("[data-reading]").textContent = early + finding[outcome.value];
    get("[data-next]").textContent = next[outcome.value];
    get("[data-remove]").hidden = !validReview(previous);
    const saved = validReview(previous) && previous.move === move.value && previous.outcome === outcome.value;
    get("[data-status]").textContent = saved ? t("已保存本次提醒。","Reminder saved.") : "";
    const reminder = get("[data-reminder]");
    reminder.hidden = !validReview(previous);
    if (!reminder.hidden) reminder.textContent = t("上次覆核的提醒　","From your last review · ") + next[previous.outcome];
    panel.querySelector("summary").classList.toggle("saved-outcome", !reminder.hidden);
  }
  move.onchange = outcome.onchange = refresh;
  function persist(record) {
    try {
      if (record) localStorage.setItem(key, JSON.stringify(record));
      else localStorage.removeItem(key);
    } catch {
      get("[data-status]").textContent = t("瀏覽器無法保存。","Browser storage is unavailable.");
      return;
    }
    previous = record;
    refresh();
  }
  get("[data-save]").onclick = () => persist({move: move.value, outcome: outcome.value});
  get("[data-remove]").onclick = () => persist(null);
  refresh();
}
