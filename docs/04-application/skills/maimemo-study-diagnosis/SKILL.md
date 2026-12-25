---
name: maimemo-study-diagnosis
description: Diagnose MaiMemo (墨墨背单词) vocabulary study progress, true-new-word density by batch, pace anomalies, 3-day/7-day review load avalanche risks, and cognate clusters, then produce actionable dual-track study adjustments. Use when analyzing MaiMemo study progress, explaining why one word list feels fast while another feels slow, forecasting upcoming review load, or implementing built-in MaiMemo analytics inside Today.
---

# MaiMemo Study Diagnosis & Load Control

Analyze MaiMemo (墨墨背单词) study telemetry to separate "familiar-word screening" from "true new-word learning", explain pace shifts objectively, forecast spaced-repetition review surges, and output concrete schedule adjustments.

## 1. Data Sources (OpenAPI v1 & `memo-api` CLI)

All analysis is **read-only**. Never persist or print `apiToken` / `MAIMEMO_API_TOKEN`. Respect official rate limits (20 req/10s, 40 req/60s, 2000 req/5h) and cache snapshots (e.g., 90s TTL).

Today exposes `GET /api/study/maimemo` and `GET /api/study/maimemo/diagnosis` (device routes add `/mobile/v1` after `/api`). Only the backend calls the following JSON RPCs under `https://open.maimemo.com/open/api/v1/memo/study/`. Use one Bearer prefix. Reject nonempty `errors` or `success === false` before reading `json.data ?? json`. HTTP 401 and 403 mean unauthorized.

| Dataset | MaiMemo OpenAPI v1 | `memo-api` CLI (non-interactive safe) | Key Fields |
|---|---|---|---|
| Daily progress | `POST get_study_progress {}` | `"" \| memo-api study progress -O json` | `finished`, `total`, `study_time` (ms) |
| Today's words | `POST get_today_items {"voc_ids":[],"spellings":[],"limit":1000}` | `"" \| memo-api study today -l 1000 -O json` | `voc_id`, `voc_spelling`, `order`, `first_response`, `is_new`, `is_finished` |
| Study records | `POST query_study_records {"voc_ids":[],"spellings":[],"as_count":false,"limit":1000}` | `"" \| memo-api study records -l 1000 -O json` | `voc_id`, `voc_spelling`, `add_date`, `next_study_date`, `last_response`, `study_count`, `tags` |
| Sticking words | `POST query_study_records {"voc_ids":[],"spellings":[],"tags":["STICKING"],"as_count":true,"limit":1000}` | `"" \| memo-api study records -t STICKING -c -O json` | `count` (records optional) |

Notes:
- SDK 1.3.1 has no offset parameter. Follow explicit server pagination only. Deduplicate by voc_id and mark truncated results partial. Use the STICKING count when tags or rows are missing.
- `first_response` values: `WELL_FAMILIAR` (too easy / mastered), `FAMILIAR` (known), `VAGUE` (fuzzy), `FORGET` (unknown), `STUDY_RESPONSE_UNSPECIFIED` (also the default when omitted), `CANCEL_WELL_FAMILIAR` (mastery withdrawn).
- In non-interactive shells, close stdin (e.g., `"" | memo-api ...`) so CLI subcommands never hang waiting for EOF.

## 2. Five-Step Deterministic Analysis

Compute all metrics deterministically before generating advice:

### Step 1: Overall Session Snapshot
- `finished / total`, `studyMinutes = round(study_time / 60000)`.
- Split `today_items` into `newCount` (`is_new === true`) vs `reviewCount` (`is_new === false`).
- Split unfinished items (`is_finished === false`) into:
  - `unstarted`: `first_response === "STUDY_RESPONSE_UNSPECIFIED"`
  - `inProgress`: `first_response !== "STUDY_RESPONSE_UNSPECIFIED"` (already encountered, still cycling).

### Step 2: Batch Segmentation by `add_date` (Difficulty & Pace Decomposition)
- Join `today_items` with `records` on `voc_id` and group by `add_date` (cluster batches added within the same minute if split by client chunks, or keep exact `add_date` batches sorted chronologically).
- For each batch, count `total`, `finished`, `WF` (`WELL_FAMILIAR`), `FAM` (`FAMILIAR`), `VAG` (`VAGUE`), `FGT` (`FORGET`), `UNSPEC`.
- Compute on `attempted = WF + FAM + VAG + FGT`:
  - `knownRate = (WF + FAM) / attempted`
  - `trueNewDensity = (VAG + FGT) / attempted`
- **Diagnosis rule**:
  - **Screening batch** (`knownRate >= 0.65`): high apparent speed (e.g., 3–4 words/min) is driven by skipping known words (`WELL_FAMILIAR` pushes `next_study_date` ~100 years out). Do not treat this as sustainable pure-new-word speed.
  - **High-density batch** (`trueNewDensity >= 0.65` and `WF < 0.05`): normal first-pass pace for pure unfamiliar academic/exam words is **1.0–2.5 min/word** (30–50 words/hour). Slowness reflects a 3–5× density jump, not low efficiency.

### Step 3: Upcoming Review Load & Avalanche Forecast
- Convert `records[].next_study_date` to local study date (`Asia/Shanghai`, `YYYY-MM-DD`).
- Exclude mastered far-future dates (`> 365` days out, e.g., `2126-*` from `WELL_FAMILIAR`).
- Aggregate due counts for `D+1`, `D+2`, `D+3` (`next3dTotal`) and `D+1..D+7` (`next7dTotal`), plus `stickingCount`.
- **Risk thresholds**:
  - `safe`: daily upcoming due `< 150` and today's true-new count (`VAG + FGT`) `<= 100`.
  - `watch`: daily due `150–249`, OR today's true-new count `> 100`, OR screening batches hiding a future density cliff.
  - `avalanche_risk`: any day in `D+1..D+3` has due `>= 250` (or active review backlog `>= 250–300`). Trigger immediate new-word throttle ("protect review, cut new words").

### Step 4: Cognate / Root-Family Clustering
- Scan today's `VAGUE`, `FORGET`, and unfinished words for morphological families sharing a stem/root (e.g., `generate/generation`, `exhibit/exhibition`, `collect/collection/collective`, `history/historian/historical`, `identify/identity`, `justify/justice/prejudice`, `religion/religious`, `intelligent/intellectual`).
- Surface the top 4–8 clusters so the learner can link 2–3 words per memory anchor instead of memorizing isolated spellings.

### Step 5: Actionable Adjustments
Apply rules based on metrics + learner constraints (e.g., sleep cutoff, daily time budget):
1. **Control by true-new count, not raw total**: cap daily `VAGUE + FORGET` at **80–100 words/day** across tracks.
2. **Dual-track split**:
   - Foundation/screening track (`knownRate >= 0.65`): time-box (45–60 min/day), quickly mark known words `WELL_FAMILIAR`/`FAMILIAR`.
   - Exam/high-density track (`trueNewDensity >= 0.65`): cap at **30–50 new words/day** (60 min), keep first-pass exposure to **40–60s/word** (pronunciation + 1 core exam meaning; skip rote spelling and rare meanings; rely on spaced repetition).
3. **Sleep & backlog boundary**: never recommend grinding past the learner's sleep cutoff; reserve the final 10 min for weak-word recall and roll remaining unstarted words to the next day.

## 3. Report Template (Chat & In-App Summary)

```markdown
### 1. 今日实时进度
- 已完成 / 总量、总时长（分钟）、新词 vs 复习占比。
- 按批次/词库拆解：熟词率（太简单 + 认识）vs 真生词率（模糊 + 忘记）。

### 2. 速度与阻力诊断
- 对比各批次真生词密度与折合纯生词速率，给出客观归因（筛熟词 vs 高密度学术词）。

### 3. 未来 3–7 天复习负载预警
- 列出 D+1 / D+2 / D+3 待复习量、顽固词数与风险等级（安全 / 控速 / 雪崩红线）。

### 4. 可直接落地的调整建议
1. 真生词控量上限与双轨配比
2. 首轮提速策略（轻量化过首轮）
3. 本批高价值同根词串记清单
4. 今晚收尾建议（严守作息边界）
```

## 4. Today Native Integration Contract

When embedding this analysis inside **Today** (`apps/persona` backend + `/study` page + Today AI Companion):

- **Backend (`apps/persona`)**:
  - Use the diagnosis endpoint above. The backend reads the DB key first, falls back to `MAIMEMO_API_TOKEN` and isolates cached results by credential.
  - Return a deterministic JSON payload:
    ```json
    {
      "asOf": "2026-12-24T22:41:00+08:00",
      "summary": {
        "finished": 360,
        "total": 400,
        "studyMinutes": 128,
        "newCount": 400,
        "reviewCount": 0,
        "trueNewCount": 99,
        "knownRate": 0.728,
        "trueNewDensity": 0.272
      },
      "batches": [
        {
          "addedAt": "2026-12-24T08:46:09.000Z",
          "total": 50,
          "finished": 10,
          "wellFamiliar": 0,
          "familiar": 3,
          "vague": 11,
          "forget": 7,
          "unstarted": 29,
          "knownRate": 0.143,
          "trueNewDensity": 0.857,
          "kind": "high_density"
        }
      ],
      "forecast": {
        "next3Days": [{ "date": "2026-12-25", "due": 35 }],
        "next3dTotal": 87,
        "next7dTotal": 87,
        "stickingCount": 0,
        "riskLevel": "safe"
      },
      "cognateClusters": [
        ["generate", "generation"],
        ["exhibit", "exhibition"],
        ["justify", "justice", "prejudice"]
      ],
      "recommendations": []
    }
    ```
- **Frontend (`/study`)**:
  - Display a compact MaiMemo diagnosis panel alongside today's vocabulary card: true-new-word count vs raw count, batch density contrast, 3-day review load bar with risk badge, and expandable cognate-family chips.
- **Today AI Companion (on-demand recall)**:
  - Expose the diagnosis summary through the existing on-demand study/workspace tool (`get_workspace_status` or dedicated read-only study diagnosis tool) so Today's AI can answer vocabulary pace and review-load questions directly without blind context injection.
