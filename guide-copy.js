// Wording for the first-visit guide: what this page answers and how to read it in under a minute.
// The page owns the layout (index.html dialog, app.js wiring). The state names below are read
// from i18n.js at render time, so the guide always uses the same words as the page.
export const GUIDE_STATES = ["PURSUE_NOW", "PURSUE_CONDITIONALLY", "HOLD_FOR_EVIDENCE", "ESCALATE", "DO_NOT_PURSUE"];

export const GUIDE_COPY = {
  "zh-TW": {
    open: "第一次來？30 秒看懂這頁",
    kicker: "使用導覽",
    title: "30 秒看懂這頁",
    answer: "一家中東飯店集團（示範）想跟你採購 USD 144,000 的室內建材，正在催你確認。這頁幫你回答：現在能不能答應？還缺什麼、該找誰確認？",
    stepsTitle: "照這 4 步看",
    steps: [
      "最上面的卡片就是結論：這筆先別承諾，下面列了三個原因。",
      "按「看這筆單怎麼談」，先讀「30 秒執行摘要」和三問速答：收不收得到錢、做不做得完、該不該現在投入。",
      "再往下是「完整證據與細節」。先看前 4 塊：下一步先做什麼、下一輪談判準備、什麼條件會翻轉判斷、我可以帶什麼進會議。其餘收在「更多細節」，想看再點開。",
      "最後的「你的決定」由你自己選。工作台只給建議，不替你拍板。",
    ],
    labelsTitle: "五種建議，怎麼讀",
    means: {
      PURSUE_NOW: "證據夠、條件清楚，可以往下談",
      PURSUE_CONDITIONALLY: "可以談，但要先把條件寫進合約",
      HOLD_FOR_EVIDENCE: "還缺關鍵資料，補齊再決定",
      ESCALATE: "條件互相矛盾或沒人能拍板，先別答應，交給負責人決定（這筆示範就是這個）",
      DO_NOT_PURSUE: "碰到硬規則，例如利潤太低或客戶查核不過",
    },
    unknownNote: "「未知」代表還沒有證據，工作台不會替你猜。看不懂的名詞，可以點「名詞小字典」。",
    demo: "這是示範：買方、聯絡人和金額都是虛構的，資料事先整理好。頁面不會上網查資料，也不會寄出任何信；只有按「今日參考匯率」時會讀一次公開匯率。",
    go: "看這筆單怎麼談 →",
    stay: "先看這頁上方",
    closeLabel: "關閉導覽",
  },
  en: {
    open: "New here? Read this page in 30 seconds",
    kicker: "Quick guide",
    title: "Read this page in 30 seconds",
    answer: "A Middle East hotel group (demo) wants to buy USD 144,000 of interior products from you and is pressing you to confirm. This page answers: can you say yes now? What is missing, and who has to confirm it?",
    stepsTitle: "Read it in 4 steps",
    steps: [
      "The card at the top is the answer: do not commit to this one yet, with the three reasons under it.",
      "Press \"See how this deal gets negotiated\" and read the 30-second executive reading and the three quick questions: will we get paid, can we deliver, should we commit now.",
      "Below that is the Evidence Room. Start with the first 4 blocks: next steps first, next negotiation prep, what would flip the decision, and what you can take to a meeting. The rest sits under \"More detail\", one click away.",
      "The last section, \"Your decision\", is yours to choose. The desk only recommends; it never decides for you.",
    ],
    labelsTitle: "The five recommendations",
    means: {
      PURSUE_NOW: "Enough evidence and clear terms; keep going",
      PURSUE_CONDITIONALLY: "Worth pursuing, but write the conditions into the deal first",
      HOLD_FOR_EVIDENCE: "Key facts are missing; get them before deciding",
      ESCALATE: "Terms contradict each other or nobody can sign off; do not say yes yet, let the decision-maker decide (this demo lands here)",
      DO_NOT_PURSUE: "A hard rule is hit, such as margin too low or a failed customer check",
    },
    unknownNote: "\"Unknown\" means there is no evidence yet; the desk never guesses. For unfamiliar terms, open the plain-words glossary.",
    demo: "This is a demo: the buyer, contact and amounts are made up, and the data was prepared in advance. The page does not search the web and sends no email; only \"Fetch today's reference rate\" reads one public exchange rate.",
    go: "See how this deal gets negotiated →",
    stay: "Stay at the top",
    closeLabel: "Close guide",
  },
};
