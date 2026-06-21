# MantaTrail Frontend — UI Backlog (cut / deferred maximalist ideas)

> 來源：三方 UI 升級評審（gemini 加法 / grok 減法 / codex 仲裁，2026-06-20）。
> 這些不是壞點子——是在「3 分鐘 demo + 量化可信度 + 實作成本」的約束下被砍或降規。
> 核心約束：**視覺複雜度是稀缺資源，只花在「證明正在發生」的地方。** 若日後脫離 demo 壓力、要做正式產品打磨，回來重估。

## A. 真衝突項（要復活必須先放寬「視覺預算」制度，否則會破壞系統）

| 項目 | 與什麼互斥 | 復活條件 |
|------|-----------|----------|
| Hero WebGL/Canvas 流體力學粒子（隨滑鼠排開星點） | 「動效預算只押 trail/proof/tamper」 | 做正式行銷站、有效能預算 + 響應式 + demo 機相容性測試後 |
| 全域 Spectral Dispersion 多層光學色散發光（邊緣偏振色防刺眼） | 「glow 只服務互動+驗證」(L1/L2) | 僅可先用於品牌 logo 極弱光邊；全域使用需重訂發光分級 |
| Hydrodynamic Easing：連線海藻般水阻擺動 | 「固定 edge + photon packet / DAG 可讀性」 | 若 DAG 節點數少且有 layout 穩定保證，可做極小幅擺動 |
| Verify fail 高頻物理震顫 shake | tamper「死掉」(dead glow + edge 熄滅) | 不建議復活——shake = 表單報錯語義，傷金融可信度 |
| 永久運行的 ambient animation | 硬規則「同時可見循環動畫 ≤2」 | 需重訂動效預算上限 |

## B. 不划算/調性不對（非互斥，核心穩定後成本低可加回）

| 項目 | 砍的真因 | 復活條件 |
|------|----------|----------|
| 聲納掃描雷達 minimap（圓形青光順時針掃） | 與 DAG 重複表達節點狀態 + cyberpunk 調性偏離量化工具 | 若 DAG 規模大需要 overview 導航，可做「中性」minimap（非雷達） |
| 溫躍層動態邊界（TopBar/SideNav 分割線滑鼠感應波動） | 不傳遞產品資訊，純增 pointer tracking + 重繪 | 純氛圍打磨階段，且確認不影響效能 |
| hover 微聲效（Web Audio） | 廉價遊戲感 + 瀏覽器音訊自動播放限制 | 不建議；僅保留 verify success 單一聲效（已列加分） |
| StatusBar cursor 與 DAG 光點同步 | demo 價值低 + 跨元件狀態耦合成本 | 做即時監控視圖時再考慮 |

## 已升格為「採納/加分」的 gemini 點子（不在 backlog，已進主規格）
- Verify 三部曲（折衷：Proving 單向光流 / Success SVG check 快繪 + 一次低幅漣漪 / Fail edge 熄滅 + hash 變紅）
- 數字滾輪（折衷：僅 backtest 落地時更新真實 Returns/Sharpe/MaxDD，150–250ms，禁無限滾動）
- verify success 單一微聲效（加分，預設靜音/首互動後啟用）
- logo 極弱 spectral 光邊（加分）

## 原始 maximalist vs minimalist 全文
- gemini 原文、grok 原文、codex 仲裁全文：見對話記錄 / `/tmp/ui-reviews.md`（仲裁輸入）+ codex verdict（2026-06-20）。
  ⚠ /tmp 會被清——若要永久保存，需另存。本檔已濃縮關鍵裁決，足以日後重建決策脈絡。
